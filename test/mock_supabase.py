#!/usr/bin/env python3
"""Servidor de prueba que imita lo que la app usa de Supabase (Auth, REST/RPC y Storage)
sobre el Postgres local, y además sirve la app en otro puerto (otro origen, como en producción).

  App:  http://127.0.0.1:8787/        (js/config.js se reescribe para apuntar a la API de prueba)
  API:  http://127.0.0.1:8788/        (auth/v1, rest/v1, storage/v1)

Las consultas corren con `set local role authenticated` y `request.jwt.claims`, igual que PostgREST,
así que los permisos (RLS, funciones con exigir()) se prueban de verdad. No se publica.
"""
import json, mimetypes, os, re, secrets, subprocess, sys, threading, time, urllib.parse, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

AQUI = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.abspath(os.path.join(AQUI, '..', 'app'))
DB = os.environ.get('MOCK_DB', 'fbe2e')
APP_PORT = int(os.environ.get('APP_PORT', 8787))
API_PORT = int(os.environ.get('API_PORT', 8788))
EXPIRA = int(os.environ.get('MOCK_EXPIRA', 3600))          # segundos de vida del token
STORAGE = os.environ.get('MOCK_STORAGE', '/tmp/mock_storage')
API_URL = f'http://127.0.0.1:{API_PORT}'
PSQL = ['psql', '-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', DB, '-X', '-q', '-A', '-t']
LOG = open(os.environ.get('MOCK_LOG', '/tmp/mock_supabase.log'), 'a', buffering=1)

tokens, refrescos, bloqueo = {}, {}, threading.Lock()
IDENT = re.compile(r'^[a-z_][a-z0-9_]*$')


class DbError(Exception):
    def __init__(self, code, message):
        super().__init__(message); self.code, self.message = code, message


def lit(v):
    return "'" + str(v).replace("'", "''") + "'"


def sql(consulta, uid=None, como_admin=False):
    """Ejecuta una consulta como el usuario del token (o como admin) y devuelve su salida (JSON)."""
    if como_admin:
        guion = f'\\set VERBOSITY verbose\n{consulta};\n'
    else:
        rol = 'authenticated' if uid else 'anon'
        claims = json.dumps({'sub': uid, 'role': rol} if uid else {'role': 'anon'})
        guion = (f'\\set VERBOSITY verbose\n\\set ON_ERROR_STOP 1\nbegin;\nset local role {rol};\n'
                 f"select set_config('request.jwt.claims', {lit(claims)}, true) \\g /dev/null\n{consulta};\ncommit;\n")
    p = subprocess.run(PSQL + ['-v', 'ON_ERROR_STOP=1'], input=guion, capture_output=True, text=True)
    if p.returncode != 0 or 'ERROR:' in p.stderr:
        m = re.search(r'ERROR:\s+([0-9A-Z]{5}):\s+(.*)', p.stderr)
        raise DbError(*(m.groups() if m else ('XX000', p.stderr.strip())))
    return p.stdout.strip()   # json_agg puede ocupar varias líneas


def emitir(usuario):
    acceso, refresco = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    with bloqueo:
        tokens[acceso] = (usuario['id'], usuario['email'], time.time() + EXPIRA)
        refrescos[refresco] = usuario
    return {'access_token': acceso, 'token_type': 'bearer', 'expires_in': EXPIRA,
            'expires_at': int(time.time() + EXPIRA), 'refresh_token': refresco,
            'user': {'id': usuario['id'], 'email': usuario['email'], 'aud': 'authenticated', 'role': 'authenticated'}}


class Base(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        LOG.write('%s %s\n' % (time.strftime('%H:%M:%S'), fmt % args))

    def responder(self, estado, cuerpo=None, tipo='application/json', extra=None):
        datos = b'' if cuerpo is None else (cuerpo if isinstance(cuerpo, bytes) else
                                            (cuerpo.encode() if isinstance(cuerpo, str) else json.dumps(cuerpo).encode()))
        self.send_response(estado)
        for k, v in (self.cors() | (extra or {})).items():
            self.send_header(k, v)
        if datos or estado != 204:
            self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(datos)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(datos)

    def cors(self):
        return {}

    def leer(self):
        n = int(self.headers.get('Content-Length') or 0)
        return self.rfile.read(n) if n else b''


class App(Base):
    """Sirve los archivos de la app; reescribe config.js para usar la API de prueba."""
    TIPOS = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8',
             '.svg': 'image/svg+xml', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json'}

    def do_GET(self):
        ruta = urllib.parse.urlparse(self.path).path
        if ruta.endswith('/'):
            ruta += 'index.html'
        archivo = os.path.abspath(os.path.join(APP_DIR, ruta.lstrip('/')))
        if not archivo.startswith(APP_DIR) or not os.path.isfile(archivo):
            return self.responder(404, 'No encontrado', 'text/plain')
        datos = open(archivo, 'rb').read()
        if ruta == '/js/config.js':
            datos = re.sub(rb"SUPABASE_URL = '[^']*'", f"SUPABASE_URL = '{API_URL}'".encode(), datos)
        tipo = self.TIPOS.get(os.path.splitext(archivo)[1], mimetypes.guess_type(archivo)[0] or 'application/octet-stream')
        self.responder(200, datos, tipo, {'Cache-Control': 'no-cache'})

    do_HEAD = do_GET


class Api(Base):
    def cors(self):
        return {'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-upsert, cache-control, x-client-info, prefer',
                'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
                'Access-Control-Max-Age': '600'}

    def do_OPTIONS(self):
        self.responder(204)

    # --- sesión del pedido
    def usuario(self):
        if not self.headers.get('apikey'):
            raise PermissionError('No API key found in request')
        auth = self.headers.get('Authorization', '')
        if not auth.startswith('Bearer '):
            return None
        t = auth[7:]
        with bloqueo:
            dato = tokens.get(t)
        if not dato:
            if t.startswith('sb_publishable_'):
                return None
            raise PermissionError('invalid JWT')
        if dato[2] < time.time():
            raise PermissionError('JWT expired')
        return dato[0]

    def error_db(self, e, uid):
        estado = {'42501': 403 if uid else 401, '23505': 409, '42883': 404, '42P01': 404, 'XX000': 500}.get(e.code, 400)
        self.responder(estado, {'code': e.code, 'details': None, 'hint': None, 'message': e.message})

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path.startswith('/storage/v1/object/public/'):
            return self.storage_get(u.path[len('/storage/v1/object/public/'):])
        if u.path.startswith('/rest/v1/'):
            return self.rest_get(u)
        self.responder(404, {'message': 'Ruta no encontrada'})

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        try:
            if u.path == '/auth/v1/token':
                return self.token(urllib.parse.parse_qs(u.query).get('grant_type', [''])[0])
            if u.path == '/auth/v1/logout':
                t = self.headers.get('Authorization', '')[7:]
                with bloqueo:
                    tokens.pop(t, None)
                return self.responder(204)
            if u.path.startswith('/rest/v1/rpc/'):
                return self.rpc(u.path[len('/rest/v1/rpc/'):])
            if u.path.startswith('/storage/v1/object/'):
                return self.storage_post(u.path[len('/storage/v1/object/'):])
        except PermissionError as e:
            return self.responder(401, {'code': 'PGRST301', 'message': str(e)})
        self.responder(404, {'message': 'Ruta no encontrada'})

    # --- auth
    def token(self, tipo):
        cuerpo = json.loads(self.leer() or b'{}')
        if not self.headers.get('apikey'):
            return self.responder(401, {'message': 'No API key found in request'})
        if tipo == 'password':
            filas = json.loads(sql(
                "select coalesce(json_agg(json_build_object('id', id, 'email', email)), '[]') from auth.users "
                f"where lower(email) = lower({lit(cuerpo.get('email', ''))}) "
                f"and encrypted_password = extensions.crypt({lit(cuerpo.get('password', ''))}, encrypted_password)",
                como_admin=True))
            if not filas:
                return self.responder(400, {'code': 400, 'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'})
            return self.responder(200, emitir(filas[0]))
        if tipo == 'refresh_token':
            with bloqueo:
                usuario = refrescos.pop(cuerpo.get('refresh_token', ''), None)
            if not usuario:
                return self.responder(400, {'code': 400, 'error_code': 'refresh_token_not_found', 'msg': 'Invalid Refresh Token: Refresh Token Not Found'})
            return self.responder(200, emitir(usuario))
        self.responder(400, {'msg': 'unsupported_grant_type'})

    # --- REST
    def rest_get(self, u):
        try:
            uid = self.usuario()
        except PermissionError as e:
            return self.responder(401, {'code': 'PGRST301', 'message': str(e)})
        vista = u.path[len('/rest/v1/'):]
        if not IDENT.match(vista):
            return self.responder(404, {'message': 'Relación inválida'})
        donde, orden, limite, desde = [], [], None, None
        for k, v in urllib.parse.parse_qsl(u.query, keep_blank_values=True):
            if k == 'select':
                if v != '*':
                    return self.responder(400, {'message': 'Solo select=* en el simulador'})
            elif k == 'order':
                for parte in v.split(','):
                    col, *mods = parte.split('.')
                    assert IDENT.match(col)
                    orden.append(col + (' desc' if 'desc' in mods else ' asc') +
                                 (' nulls first' if 'nullsfirst' in mods else ' nulls last' if 'nullslast' in mods else ''))
            elif k == 'limit':
                limite = int(v)
            elif k == 'offset':
                desde = int(v)
            else:
                if not IDENT.match(k):
                    return self.responder(400, {'message': f'Columna inválida {k}'})
                op, _, val = v.partition('.')
                if op == 'in':
                    valores = [x.strip().strip('"') for x in val.strip('()').split(',') if x.strip()]
                    donde.append(f'{k} in ({", ".join(map(lit, valores))})' if valores else 'false')
                elif op == 'is':
                    donde.append(f'{k} is {"null" if val == "null" else "true" if val == "true" else "false"}')
                elif op in ('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike'):
                    sim = {'eq': '=', 'neq': '<>', 'gt': '>', 'gte': '>=', 'lt': '<', 'lte': '<=', 'ilike': 'ilike'}[op]
                    donde.append(f'{k} {sim} {lit(val.replace("*", "%"))}')
                else:
                    return self.responder(400, {'message': f'Operador no soportado {op}'})
        consulta = f'select * from public.{vista}'
        if donde: consulta += ' where ' + ' and '.join(donde)
        if orden: consulta += ' order by ' + ', '.join(orden)
        if limite is not None: consulta += f' limit {limite}'
        if desde is not None: consulta += f' offset {desde}'
        try:
            salida = sql(f"select coalesce(json_agg(t), '[]') from ({consulta}) t", uid)
            self.responder(200, salida)
        except DbError as e:
            self.error_db(e, uid)

    def rpc(self, fn):
        uid = self.usuario()
        if not IDENT.match(fn):
            return self.responder(404, {'message': 'Función inválida'})
        cuerpo = json.loads(self.leer() or b'{}')
        try:
            salida = sql(f'select coalesce(to_json(public.{fn}(p => {lit(json.dumps(cuerpo.get("p", {})))}::jsonb)), \'null\')', uid)
            self.responder(200, salida)
        except DbError as e:
            self.error_db(e, uid)

    # --- Storage
    def storage_post(self, resto):
        uid = self.usuario()
        balde, _, nombre = resto.partition('/')
        nombre = urllib.parse.unquote(nombre)
        datos = self.leer()
        tipo = self.headers.get('Content-Type', '')
        if tipo not in ('image/webp', 'image/jpeg', 'image/png'):
            return self.responder(415, {'statusCode': '415', 'error': 'invalid_mime_type', 'message': f'mime type {tipo} is not supported'})
        if len(datos) > 5 * 1024 * 1024:
            return self.responder(413, {'statusCode': '413', 'error': 'Payload too large', 'message': 'The object exceeded the maximum allowed size'})
        destino = os.path.join(STORAGE, balde, nombre)
        if os.path.exists(destino) and self.headers.get('x-upsert', 'false') != 'true':
            return self.responder(409, {'statusCode': '409', 'error': 'Duplicate', 'message': 'The resource already exists'})
        try:
            sql(f"insert into storage.objects (bucket_id, name, owner, metadata) values ({lit(balde)}, {lit(nombre)}, "
                f"{lit(uid) if uid else 'null'}, {lit(json.dumps({'mimetype': tipo, 'size': len(datos)}))}) returning id", uid)
        except DbError as e:
            if e.code == '42501':
                return self.responder(403, {'statusCode': '403', 'error': 'Unauthorized', 'message': 'new row violates row-level security policy'})
            return self.error_db(e, uid)
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        with open(destino, 'wb') as f:
            f.write(datos)
        with open(destino + '.tipo', 'w') as f:
            f.write(tipo)
        self.responder(200, {'Key': f'{balde}/{nombre}', 'Id': str(uuid.uuid4())})

    def storage_get(self, resto):
        balde, _, nombre = resto.partition('/')
        archivo = os.path.abspath(os.path.join(STORAGE, balde, urllib.parse.unquote(nombre)))
        if not archivo.startswith(os.path.abspath(STORAGE)) or not os.path.isfile(archivo):
            return self.responder(400, {'statusCode': '404', 'error': 'not_found', 'message': 'Object not found'})
        tipo = open(archivo + '.tipo').read() if os.path.exists(archivo + '.tipo') else 'application/octet-stream'
        self.responder(200, open(archivo, 'rb').read(), tipo, {'Cache-Control': 'max-age=31536000'})


def main():
    os.makedirs(STORAGE, exist_ok=True)
    servidores = [ThreadingHTTPServer(('127.0.0.1', APP_PORT), App), ThreadingHTTPServer(('127.0.0.1', API_PORT), Api)]
    for s in servidores:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    print(f'App en http://127.0.0.1:{APP_PORT}/  ·  API en {API_URL}  ·  base {DB}', flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
