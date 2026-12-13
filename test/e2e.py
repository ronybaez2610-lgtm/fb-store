#!/usr/bin/env python3
"""Prueba de punta a punta de la etapa 1 con el simulador de Supabase (mock_supabase.py).

Recorre lo que pide el documento de requisitos: ingreso (con error), permisos por persona,
catálogo con colores/fotos/talles y escalas, entradas con y sin proveedor, anulación con motivo,
inventario, ficha con historial, permisos negados, cambio de contraseña, apertura sin internet,
y las mismas pantallas en un celular Android. Guarda capturas en test/capturas/.
"""
import asyncio, glob, io, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request, uuid
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
from decodificar_barras import decodificar_anchos, corridas

AQUI = os.path.dirname(os.path.abspath(__file__))
BASE, API = 'http://127.0.0.1:8787/', 'http://127.0.0.1:8788'
KEY = 'sb_publishable_8aI_9v0R5qTu3qLPjpAVuQ_kop_UMHz'
FOTOS = '/home/claude/fb/assets'
OUT = os.path.join(AQUI, 'capturas')
HOY = time.strftime('%Y-%m-%d')
problemas, consola = [], []


def ok(cond, texto):
    print(('  ✔ ' if cond else '  ✘ ') + texto, flush=True)
    if not cond:
        problemas.append(texto)


# ---------------------------------------------------------------- API directa (para cargar más datos rápido)
def api(metodo, ruta, cuerpo=None, token=None, datos=None, tipo=None):
    h = {'apikey': KEY}
    if token: h['Authorization'] = 'Bearer ' + token
    if cuerpo is not None:
        datos, h['Content-Type'] = json.dumps(cuerpo).encode(), 'application/json'
    elif tipo:
        h['Content-Type'] = tipo
    req = urllib.request.Request(API + ruta, data=datos, headers=h, method=metodo)
    try:
        with urllib.request.urlopen(req) as r:
            t = r.read()
            return json.loads(t) if t else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'{metodo} {ruta} → {e.code} {e.read().decode()}')


def token(usuario, clave):
    return api('POST', '/auth/v1/token?grant_type=password', {'email': f'{usuario}@fbstore.local', 'password': clave})['access_token']


def rpc(tok, fn, p):
    return api('POST', f'/rest/v1/rpc/{fn}', {'p': p}, tok)


def webp(ruta, lado):
    im = Image.open(ruta).convert('RGBA')
    im.thumbnail((lado, lado), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=85)
    return b.getvalue()


# Productos que se cargan por API (los dos primeros se cargan a mano en la interfaz)
EXTRA = [
    (1, 'Nike', 'Phantom GX 2 Pro', 520000, [('Rosa/Blanco', 'raw/p_nike_pink.png', '39-43')]),
    (1, 'Nike', 'Mercurial Superfly 10', 600000, [('Amarillo flúor', 'raw/p_nike_volt.png', '40-44'), ('Negro/Rosa', 'raw/p_nike_tiger.png', '40-43')]),
    (1, 'Adidas', 'Predator Elite', 580000, [('Blanco/Rojo', 'raw2/b_predator_white.png', '39-43')]),
    (1, 'Adidas', 'F50 League', 380000, [('Rojo', 'raw/p_adidas_red_ic.png', '38-42')]),
    (1, 'Umbro', 'Pro 5 Futsal', 340000, [('Verde agua', 'cut/s_umbro_teal_white.png', '38-43')]),
    (2, 'Lotto', 'Runner Plus', 320000, [('Negro', 'raw2/s_lotto_black.png', '37-42'), ('Crema', 'raw2/s_lotto_cream.png', '36-40')]),
    (3, 'Adidas', 'Camiseta Argentina', 250000, [('Celeste/Blanco', 'cut/j_argentina.png', 'S M L XL')]),
    (3, 'Nike', 'Camiseta Brasil', 250000, [('Amarilla', 'cut/j_brasil_yellow.png', 'S M L XL')]),
    (3, 'Puma', 'Camiseta Portugal', 240000, [('Roja', 'cut/j_portugal_red.png', 'S M L XL')]),
]


def talles(t):
    m = re.match(r'^(\d+)-(\d+)$', t)
    return [str(x) for x in range(int(m[1]), int(m[2]) + 1)] if m else t.split()


def cargar_extra(tok):
    variantes = {}
    for cat, marca, nombre, precio, colores in EXTRA:
        mid = str(uuid.uuid4()); cols = []
        for cnom, foto, rango in colores:
            cid = str(uuid.uuid4())
            ruta = f'm/{mid}/{cid}/{uuid.uuid4()}.webp'
            api('POST', '/storage/v1/object/productos/' + ruta, token=tok, datos=webp(f'{FOTOS}/{foto}', 1600), tipo='image/webp')
            api('POST', '/storage/v1/object/productos/' + ruta.replace('.webp', '_t.webp'), token=tok, datos=webp(f'{FOTOS}/{foto}', 480), tipo='image/webp')
            vs = [{'id': str(uuid.uuid4()), 'talle': t, 'stock_minimo': 2 if cat == 1 else 1} for t in talles(rango)]
            cols.append({'id': cid, 'nombre': cnom, 'fotos': [ruta], 'variantes': vs})
            for v in vs:
                variantes[(nombre, cnom, v['talle'])] = v['id']
        rpc(tok, 'guardar_modelo', {'id': mid, 'categoria_id': cat, 'marca': marca, 'nombre': nombre, 'precio': precio, 'colores': cols})
    return variantes


def entradas_extra(tok, vs, proveedor_id):
    def it(nombre, color, cant, costo=None):
        return [{'variante_id': vs[(nombre, color, t)], 'cantidad': c, 'costo_unitario': costo} for t, c in cant.items()]
    rpc(tok, 'registrar_compra', {'id': str(uuid.uuid4()), 'fecha': '2026-12-02', 'proveedor_id': proveedor_id, 'nota': 'Remito 4471',
        'items': it('Phantom GX 2 Pro', 'Rosa/Blanco', {'39': 2, '40': 3, '41': 4, '42': 3, '43': 1}, 330000)
        + it('Mercurial Superfly 10', 'Amarillo flúor', {'40': 2, '41': 3, '42': 2, '43': 1}, 390000)})
    rpc(tok, 'registrar_compra', {'id': str(uuid.uuid4()), 'fecha': '2026-12-03', 'proveedor_nuevo': {'id': str(uuid.uuid4()), 'nombre': 'Importadora del Este', 'telefono': '0983 555 210'},
        'items': it('Predator Elite', 'Blanco/Rojo', {'40': 2, '41': 3, '42': 1}, 360000) + it('F50 League', 'Rojo', {'38': 1, '39': 3, '40': 4, '41': 2})
        + it('Pro 5 Futsal', 'Verde agua', {'39': 3, '40': 4, '41': 1, '42': 2})})
    rpc(tok, 'registrar_compra', {'id': str(uuid.uuid4()), 'fecha': '2026-12-04',
        'items': it('Runner Plus', 'Negro', {'38': 2, '39': 3, '40': 3, '41': 2}) + it('Runner Plus', 'Crema', {'36': 2, '37': 3, '38': 1})
        + it('Camiseta Argentina', 'Celeste/Blanco', {'S': 3, 'M': 6, 'L': 5, 'XL': 2}) + it('Camiseta Brasil', 'Amarilla', {'M': 4, 'L': 1})
        + it('Camiseta Portugal', 'Roja', {'S': 2, 'M': 3, 'L': 3, 'XL': 1})})


# ---------------------------------------------------------------- ayudas de navegador
# imágenes visibles ya cargadas (las diferidas fuera de pantalla no cuentan)
IMAGENES = "() => [...document.images].filter(i => i.loading !== 'lazy' || i.getBoundingClientRect().top < innerHeight + 200).every(i => i.complete)"


async def vista(page):
    await page.wait_for_function("() => { const v = document.getElementById('vista') || document.querySelector('.ingreso');"
                                 " return v && !v.querySelector('.cargando') && v.children.length > 0 }", timeout=15000)
    await page.wait_for_function(IMAGENES, timeout=15000)
    await page.wait_for_timeout(250)


async def ir(page, ruta):
    await page.evaluate("r => { location.hash = '#' + r }", ruta)
    await page.wait_for_timeout(60)
    await vista(page)


async def foto(page, nombre, completa=False, sin_avisos=True):
    if sin_avisos:
        await page.evaluate("document.querySelectorAll('.aviso').forEach(a => a.remove())")
    ruta = os.path.join(OUT, nombre + '.png')
    if completa:
        # pantalla tan alta como la página: así el menú fijo y las filas diferidas se ven como al desplazarse
        vp = page.viewport_size
        alto = await page.evaluate('Math.max(document.documentElement.scrollHeight, innerHeight)')
        await page.set_viewport_size({'width': vp['width'], 'height': alto})
        await page.wait_for_timeout(350)
        await page.wait_for_function("() => [...document.images].every(i => i.complete)", timeout=15000)
        await page.screenshot(path=ruta)
        await page.set_viewport_size(vp)
        await page.wait_for_timeout(100)
        return
    await page.wait_for_function(IMAGENES, timeout=15000)
    await page.screenshot(path=ruta)


async def aviso(page, texto, timeout=15000):
    el = page.locator('.aviso', has_text=texto).first
    try:
        await el.wait_for(timeout=timeout); return True
    except Exception:
        avisos = await page.locator('.aviso').all_inner_texts()
        print('    avisos en pantalla:', avisos)
        return False


async def ingresar(page, usuario, clave):
    await page.goto(BASE)
    await page.wait_for_selector('.ingreso-caja')
    await page.fill('#usuario', usuario); await page.fill('#clave', clave)
    await page.click('.ingreso-caja button[type=submit]')


async def salir(page, movil=False):
    if movil:
        await page.click('.nav-movil button:has-text("Más")')
        await page.click('.hoja-mas button:has-text("Cerrar sesión")')
    else:
        await page.click('.barra .avatar')
        await page.click('.menu-usuario button:has-text("Cerrar sesión")')
    await page.wait_for_selector('.ingreso-caja')


# ---------------------------------------------------------------- códigos de barras
compacto = lambda c: re.sub(r'[^A-Z0-9.]', '', c.upper())
barras = lambda c: re.sub(r'^[A-Z]{3}', '', compacto(c))   # lo que va en el código de barras: 00010140


async def barras_en_pantalla(page, selector):
    """Lee los códigos de barras dibujados (SVG): reconstruye los anchos desde el dibujo y los decodifica."""
    caminos = await page.eval_on_selector_all(selector + ' svg path', 'ps => ps.map(p => p.getAttribute("d"))')
    leidos = []
    for d in caminos:
        barras = [(float(x), float(w)) for x, w in re.findall(r'M([\d.]+) 0h([\d.]+)', d)]
        anchos = []
        for i, (x, w) in enumerate(barras):
            if i:
                anchos.append(round(x - (barras[i - 1][0] + barras[i - 1][1])))
            anchos.append(round(w))
        leidos.append(decodificar_anchos(anchos, por_bordes=False))
    return leidos


def barras_en_pdf(pdf, ppp, cajas_mm=None, girar=False):
    """Pasa el PDF a imagen como lo haría una impresora (ppp puntos por pulgada) y lee los códigos como un lector.
    girar: la etiqueta salió girada (rollo angosto); se endereza la imagen antes de leer."""
    carpeta = tempfile.mkdtemp()
    subprocess.run(['pdftoppm', '-r', str(ppp), '-png', pdf, os.path.join(carpeta, 'p')], check=True)
    leidos = []
    for ruta in sorted(glob.glob(os.path.join(carpeta, 'p-*.png'))):
        img = Image.open(ruta).convert('L')
        if girar:
            img = img.rotate(90, expand=True)
        for caja in (cajas_mm or [None]):
            parte = img.crop(tuple(int(v * ppp / 25.4) for v in caja)) if caja else img
            a = np.asarray(parte)
            transiciones = np.abs(np.diff((a < 128).astype(np.int8), axis=1)).sum(axis=1)
            filas = np.flatnonzero(transiciones >= 30)
            if not len(filas):
                leidos.append(None); continue
            # las barras son el bloque de filas seguidas más alto (las letras también tienen muchos bordes)
            barras = max(np.split(filas, np.flatnonzero(np.diff(filas) > 1) + 1), key=len)
            try:
                leidos.append(decodificar_anchos(corridas(a[barras[len(barras) // 2]])))
            except ValueError:
                leidos.append(None)
    return leidos


async def escanear(page, texto):
    """Como un lector USB: escribe muy rápido y termina con Enter."""
    await page.keyboard.type(texto, delay=6)
    await page.keyboard.press('Enter')
    await page.wait_for_timeout(450)


async def agregado(page):
    """Al agregar un artículo, la app pasa el cursor a su cantidad un instante después: se espera eso
    antes de seguir escribiendo (si no, lo que se escribe puede caer en la cantidad)."""
    try:
        await page.wait_for_function("document.activeElement && document.activeElement.classList.contains('input-cant')", timeout=3000)
    except Exception:
        pass


async def nuevo_producto(page, cat, marca, nombre, precio, desc, colores):
    await ir(page, '/productos/nuevo')
    await page.select_option('label.campo:has-text("Categoría") select', label=cat)
    await page.fill('label.campo:has-text("Marca") input', marca)
    await page.fill('label.campo:has-text("Nombre del modelo") input', nombre)
    await page.fill('label.campo:has-text("Precio de venta") input', str(precio))
    await page.fill('label.campo:has-text("Descripción") textarea', desc)
    for i, c in enumerate(colores):
        if i:
            await page.click('button:has-text("Agregar otro color")')
        b = page.locator('.color-bloque').nth(i)
        await b.locator('.color-cab input.input').fill(c['nombre'])
        await b.locator('input[type=file]').set_input_files([f'{FOTOS}/{f}' for f in c['fotos']])
        await page.wait_for_function("() => !document.body.innerText.includes('Preparando…')", timeout=30000)
        await b.locator('.agregar-talles input[type=number]').fill(str(c['minimo']))
        if c.get('botones'):
            for t in c['botones']:
                await b.get_by_role('button', name=t, exact=True).click()
        else:
            await b.locator('.agregar-talles input.input').first.fill(c['talles'])
            await b.locator('.agregar-talles button:has-text("Agregar talles")').click()
        for talle, escalas in c.get('escalas', {}).items():
            fila = b.locator('.tabla-talles tbody tr').filter(has=page.locator(f'input.w-talle[value="{talle}"]'))
            if not await fila.count():   # el valor se pone por propiedad: se busca por posición
                idx = c['orden'].index(talle)
                fila = b.locator('.tabla-talles tbody tr').nth(idx)
            for k, val in enumerate(escalas):
                await fila.locator('input.w-escala').nth(k).fill(val)


async def main():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        os.remove(os.path.join(OUT, f))
    subprocess.run(['bash', os.path.join(AQUI, 'preparar_e2e.sh')], check=True, capture_output=True)
    open('/tmp/mock_supabase.log', 'w').close()
    srv = subprocess.Popen([sys.executable, os.path.join(AQUI, 'mock_supabase.py')], env={**os.environ, 'MOCK_EXPIRA': '95'})
    time.sleep(1.0)
    try:
        async with async_playwright() as p:
            nav = await p.chromium.launch()
            try:
                await escritorio(nav)
                await movil(nav)
                await sin_internet(nav)
            except Exception:
                pg = PAGINAS[-1]
                await pg.screenshot(path=os.path.join(OUT, 'zz_fallo.png'))
                print('URL:', pg.url, '\nPANTALLA:', (await pg.inner_text('body'))[:600], '\nCONSOLA:', consola[-5:])
                raise
            await nav.close()
    finally:
        srv.terminate()
    log = open('/tmp/mock_supabase.log').read()
    renov = log.count('grant_type=refresh_token')
    ok(renov > 0, f'la sesión se renovó sola {renov} veces (tokens de 95 s: se renuevan a los 5 s)')
    ok(' 500 ' not in log, 'el simulador no devolvió errores 500')
    errores = [c for c in consola if 'Failed to load resource' not in c and 'Prueba de registro de errores' not in c]
    ok(not errores, 'sin errores de JavaScript en la consola' + (f': {errores[:5]}' if errores else ''))
    print('\nRESULTADO:', 'TODO OK' if not problemas else f'{len(problemas)} problema(s)')
    for x in problemas:
        print('  -', x)


def escuchar(page):
    page.on('console', lambda m: consola.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: consola.append('pageerror: ' + str(e)))


PAGINAS = []


async def escritorio(nav):
    ctx = await nav.new_context(viewport={'width': 1440, 'height': 900}, locale='es-PY', timezone_id='America/Asuncion',
                                permissions=['clipboard-read', 'clipboard-write'])
    page = await ctx.new_page(); escuchar(page); PAGINAS.append(page)

    print('\n1. Ingreso y usuarios (Lolo, administrador)')
    await page.goto(BASE); await page.wait_for_selector('.ingreso-caja'); await page.wait_for_timeout(300)
    await foto(page, 'd01_ingreso')
    await ingresar(page, 'lolo', 'equivocada')
    await page.wait_for_selector('.error-caja:not([hidden])')
    await page.wait_for_selector('.ingreso-caja button[type=submit]:not([disabled])')
    txt = await page.inner_text('.error-caja')
    ok('incorrectos' in txt, f'contraseña equivocada → "{txt.strip()}"')
    await foto(page, 'd02_ingreso_error')
    await page.fill('#clave', 'lolo123'); await page.click('.ingreso-caja button[type=submit]')
    await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    ok(await page.locator('.nav a:has-text("Usuarios")').count() == 1, 'el administrador ve "Usuarios" en el menú')
    await foto(page, 'd03_inicio_vacio')

    await ir(page, '/usuarios')
    for usuario, nombre, perfil, local in [('tio', 'Tío', 'Encargado de mercadería', 'Paraguarí'), ('mama', 'Mamá', 'Pedidos a proveedores', 'Carapeguá')]:
        await page.locator('tr', has_text='@' + usuario).locator('button:has-text("Editar")').click()
        dlg = page.locator('.ventana')
        await dlg.locator('label.campo:has-text("Nombre") input').fill(nombre)
        await dlg.locator('label.campo:has-text("Local habitual") select').select_option(label=local)
        await dlg.locator(f'button:has-text("{perfil}")').click()
        if usuario == 'mama':
            await page.wait_for_timeout(200); await foto(page, 'd05_usuarios_editar')
        await dlg.locator('.ventana-pie button:has-text("Guardar")').click()
        ok(await aviso(page, f'Permisos de {nombre} guardados'), f'{nombre}: perfil "{perfil}" guardado')
        await page.wait_for_timeout(300)
    await page.locator('tr', has_text='@lolo').locator('button:has-text("Editar")').click()
    ok(await page.locator('.ventana input[type=checkbox]:disabled').count() == 2, 'Lolo no puede quitarse el admin ni desactivarse (casillas bloqueadas)')
    await page.click('.ventana-pie button:has-text("Cancelar")')
    await vista(page); await foto(page, 'd04_usuarios')
    ok('@tio · Paraguarí' in await page.inner_text('#vista'), 'el tío queda con Paraguarí como local habitual')
    await salir(page)

    print('\n2. Catálogo (Tío, mercadería)')
    await ingresar(page, 'tio', 'tio123'); await page.wait_for_selector('h1:has-text("Resumen del día")')
    ok(await page.locator('.nav a:has-text("Usuarios")').count() == 0, 'el tío no ve "Usuarios"')
    await ir(page, '/productos'); await foto(page, 'd06_catalogo_vacio')
    await nuevo_producto(page, 'Botines', 'Nike', 'Tiempo Legend 10 Academy', 450000, 'Botín para césped natural y sintético. Capellada de cuero sintético.', [
        {'nombre': 'Negro/Dorado', 'fotos': ['raw/p_nike_blackgold.png'], 'talles': '39-43', 'minimo': 2, 'orden': ['39', '40', '41', '42', '43'],
         'escalas': {'40': ['40', '38', '6', '7'], '41': ['41', '39', '7', '8'], '42': ['42', '40', '7,5', '8,5']}},
        {'nombre': 'Azul/Blanco', 'fotos': ['raw/p_nike_tiempo_blue.png', 'raw/p_nike_whiteblue.png'], 'talles': '40, 41, 42', 'minimo': 1, 'orden': ['40', '41', '42']},
    ])
    await page.wait_for_timeout(300); await foto(page, 'd07_producto_nuevo', completa=True)
    await page.click('button[type=submit]:has-text("Guardar producto")')
    await page.wait_for_selector('.ficha-titulo', timeout=30000); await vista(page)
    ok(await aviso(page, 'Producto guardado con 8 códigos'), 'botín guardado: 8 códigos (5 + 3 talles)')
    codigos = await page.locator('td.codigo').all_inner_texts()
    ok(codigos[:2] == ['BOT-0001-01-39', 'BOT-0001-01-40'], f'códigos automáticos por modelo+color+talle: {codigos[:5]}')
    ok('EUR 40 · BR 38 · UK 6 · US 7' in await page.inner_text('.tabla'), 'escalas EUR/BR/UK/US guardadas y visibles')
    await foto(page, 'd08_ficha_sin_stock', completa=True)

    await nuevo_producto(page, 'Ropa', 'Puma', 'Camiseta Paraguay Titular', 250000, 'Camiseta oficial de la Albirroja.', [
        {'nombre': 'Rojo/Blanco', 'fotos': ['cut/j_paraguay.png'], 'botones': ['S', 'M', 'L', 'XL'], 'minimo': 2}])
    ok(await page.locator('.tabla-talles th:has-text("EUR")').count() == 0, 'las remeras no piden escalas de calzado')
    await page.click('button[type=submit]:has-text("Guardar producto")')
    await page.wait_for_selector('.ficha-titulo', timeout=30000)
    ok(await aviso(page, 'Producto guardado con 4 códigos'), 'remera guardada con talles S/M/L/XL')
    codigos = await page.locator('td.codigo').all_inner_texts()
    ok(codigos[:1] == ['ROP-0002-01-S'], f'la categoría Ropa (remeras y shorts) arranca sus códigos con ROP: {codigos[:2]}')

    # Categoría nueva: Termos y guampas, con capacidades y talle Único
    await ir(page, '/productos/nuevo')
    opciones = await page.locator('label.campo:has-text("Categoría") option').all_inner_texts()
    ok(opciones[1:] == ['Botines', 'Championes', 'Ropa', 'Accesorios', 'Termos y guampas'], f'categorías: {opciones[1:]}')
    await page.select_option('label.campo:has-text("Categoría") select', label='Accesorios')
    ayuda = await page.inner_text('label.campo:has-text("Categoría") .campo-ayuda')
    ok('rodilleras, canilleras, guantes y coderas' in ayuda, f'Accesorios muestra qué va ahí: "{ayuda}"')
    await nuevo_producto(page, 'Termos y guampas', 'Hydrate', 'Vaso térmico', 350000, 'Vaso térmico con tapa y bombilla.', [
        {'nombre': 'Verde agua', 'fotos': ['cut/t_vaso.png'], 'talles': '1,2 L, 40oz', 'minimo': 1}])
    b = page.locator('.color-bloque').first
    ok(await b.get_by_role('button', name='Único', exact=True).count() == 1, 'los termos tienen el botón rápido "Único"')
    await b.get_by_role('button', name='Único', exact=True).click()
    talles_v = await b.locator('.tabla-talles input.w-talle').evaluate_all('els => els.map(e => e.value)')
    ok(talles_v == ['1,2 L', '40 oz', 'Único'], f'capacidades y Único como talles: {talles_v}')
    await page.wait_for_timeout(300); await foto(page, 'd08b_termo_nuevo', completa=True)
    await page.click('button[type=submit]:has-text("Guardar producto")')
    await page.wait_for_selector('.ficha-titulo', timeout=30000)
    codigos = await page.locator('td.codigo').all_inner_texts()
    ok(codigos == ['TER-0003-01-1.2L', 'TER-0003-01-40OZ', 'TER-0003-01-U'], f'códigos de la categoría nueva: {codigos}')

    tok_tio = token('tio', 'tio123')
    vs = cargar_extra(tok_tio)
    print(f'  · {len(EXTRA)} productos más cargados por API ({len(vs)} talles)')
    await salir(page)

    print('\n3. Entradas de mercadería (Mamá, pedidos a proveedores)')
    await ingresar(page, 'mama', 'mama123'); await page.wait_for_selector('h1:has-text("Resumen del día")')
    await ir(page, '/productos')
    ok(await page.locator('a:has-text("Nuevo producto")').count() == 0, 'la mamá no ve "Nuevo producto"')
    await ir(page, '/productos/nuevo')
    ok('no tiene permiso' in await page.inner_text('#vista'), 'la mamá no puede entrar a cargar productos')
    await foto(page, 'd09_sin_permiso')
    await ir(page, '/compras'); await foto(page, 'd10_compras_vacio')
    await ir(page, '/compras/nueva')
    await page.click('.opciones label:has-text("Proveedor nuevo")')
    await page.fill('input[placeholder="Nombre del proveedor"]', 'Distribuidora Asunción')
    await page.fill('input[placeholder="Teléfono (opcional)"]', '0981 123 456')
    buscar = page.locator('.buscador input[type=search]')
    for codigo, cant, costo in [('BOT-0001-01-40', 3, 290000), ('BOT-0001-01-41', 4, 290000), ('BOT-0001-01-42', 1, 290000),
                                ('BOT-0001-02-41', 2, 290000), ('ROP-0002-01-M', 5, 120000), ('ROP-0002-01-L', 4, 120000)]:
        await buscar.fill(codigo.lower())
        await page.wait_for_selector('.resultados:not([hidden]) button')
        await buscar.press('Enter'); await agregado(page)
        fila = page.locator('tbody tr', has_text=codigo)
        await fila.locator('.input-cant').fill(str(cant))
        await fila.locator('input:not(.input-cant)').fill(str(costo))
    await buscar.fill('tiempo azul 42')
    await page.wait_for_selector('.resultados:not([hidden]) button')
    await page.wait_for_timeout(150); await foto(page, 'd11_entrada_buscador')
    await page.locator('.resultados button').first.click(); await agregado(page)
    await page.locator('tbody tr', has_text='BOT-0001-02-42').locator('.input-cant').fill('2')
    await page.fill('textarea', 'Remito 0012-345')
    await page.wait_for_timeout(200); await foto(page, 'd12_entrada_nueva', completa=True)
    await page.click('button[type=submit]:has-text("Registrar entrada")')
    await page.wait_for_selector('.encabezado .numero:has-text("E-0001")', timeout=20000); await vista(page)
    ok(await aviso(page, '21 unidades sumadas'), 'entrada E-0001 registrada con proveedor nuevo (21 unidades)')
    await foto(page, 'd13_entrada_detalle', completa=True)

    tok_mama = token('mama', 'mama123')
    provs = api('GET', '/rest/v1/v_proveedores?select=*', token=tok_mama)
    entradas_extra(tok_mama, vs, provs[0]['id'])
    # Segunda entrada sin proveedor, desde la ficha (vienen todos los talles del color)
    tiempo = api('GET', '/rest/v1/v_catalogo?select=*&nombre=eq.Tiempo%20Legend%2010%20Academy&order=color.asc', token=tok_mama)
    negro = next(c for c in tiempo if c['color'] == 'Negro/Dorado')
    await ir(page, f'/productos/{negro["modelo_id"]}?color={negro["color_id"]}')
    await page.click('a:has-text("Registrar entrada")'); await vista(page)
    ok(await page.locator('tbody tr').count() == 5, 'desde la ficha se precargan los 5 talles del color')
    await page.locator('tbody tr', has_text='BOT-0001-01-43').locator('.input-cant').fill('2')
    await page.locator('tbody tr', has_text='BOT-0001-01-39').locator('.input-cant').fill('1')
    await page.click('button[type=submit]:has-text("Registrar entrada")')
    await page.wait_for_selector('.encabezado .numero:has-text("E-0005")', timeout=20000); await vista(page)
    ok('Sin proveedor' in await page.inner_text('#vista'), 'entrada E-0005 sin proveedor (el proveedor es opcional)')
    # reintento con el mismo id: no duplica
    e5 = api('GET', '/rest/v1/v_compras?select=*&numero=eq.5', token=tok_mama)[0]
    t43 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-43', token=tok_mama)[0]
    antes = t43['fisico']
    rpc(tok_mama, 'registrar_compra', {'id': e5['id'], 'items': [{'variante_id': t43['id'], 'cantidad': 2}]})
    despues = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-43', token=tok_mama)[0]['fisico']
    ok(antes == despues == 2, f'reintentar la misma entrada no suma dos veces (stock {antes} → {despues})')

    print('\n3b. Envíos entre locales (Mamá, desde Carapeguá)')
    await ir(page, f'/productos/{negro["modelo_id"]}?color={negro["color_id"]}')
    await page.click('a:has-text("Enviar a otro local")'); await vista(page)
    ok(await page.locator('label.campo:has-text("Desde") select').input_value() == '1' and
       await page.locator('label.campo:has-text("Hacia") select').input_value() == '2', 'el envío sale de Carapeguá (local de la mamá) hacia Paraguarí')
    ok(await page.locator('tbody tr').count() == 5, 'se precargan los talles que hay en Carapeguá (39 al 43)')
    await page.locator('tbody tr', has_text='BOT-0001-01-40').locator('.input-cant').fill('2')
    await page.locator('tbody tr', has_text='BOT-0001-01-41').locator('.input-cant').fill('1')
    await page.locator('tbody tr', has_text='BOT-0001-01-42').locator('.input-cant').fill('5')
    await page.click('button[type=submit]:has-text("Registrar envío")')
    ok(await aviso(page, 'De BOT-0001-01-42 hay 1 en Carapeguá'), 'no deja mandar más de lo que hay en el local de origen')
    await page.locator('tbody tr', has_text='BOT-0001-01-42').locator('.input-cant').fill('0')
    await page.fill('textarea', 'Lo lleva el tío el sábado')
    await page.wait_for_timeout(150); await foto(page, 'd13b_envio_nuevo', completa=True)
    await page.click('button[type=submit]:has-text("Registrar envío")')
    await page.wait_for_selector('.encabezado .numero:has-text("ENV-0001")', timeout=20000); await vista(page)
    ok(await aviso(page, 'en camino a Paraguarí'), 'ENV-0001 registrado: 3 pares salen de Carapeguá, en camino a Paraguarí')
    await foto(page, 'd13c_envio_en_camino', completa=True)
    t40 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-40', token=tok_mama)[0]
    ok([x['disponible'] for x in t40['por_local']] == [1, 0] and t40['en_camino'] == 2,
       f'talle 40: Carapeguá 1, Paraguarí 0 y 2 en camino ({t40["por_local"]}, en camino {t40["en_camino"]})')
    # un segundo envío que se anula antes de llegar: la mercadería vuelve a Carapeguá
    rem_m = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.ROP-0002-01-M', token=tok_mama)[0]
    env2 = str(uuid.uuid4())
    rpc(tok_mama, 'registrar_envio', {'id': env2, 'origen_id': 1, 'destino_id': 2, 'items': [{'variante_id': rem_m['id'], 'cantidad': 2}]})
    await ir(page, '/envios/' + env2)
    await page.click('button:has-text("Anular envío")')
    await page.fill('.ventana textarea', 'Al final no se mandó')
    await page.click('.ventana-pie button:has-text("Anular envío")')
    ok(await aviso(page, 'volvió a Carapeguá'), 'ENV-0002 anulado con motivo: vuelve a Carapeguá')
    await page.wait_for_selector('.sello-anulada'); await vista(page)
    await foto(page, 'd13d_envio_anulado')
    rem_m2 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.ROP-0002-01-M', token=tok_mama)[0]
    ok(rem_m2['por_local'][0]['disponible'] == rem_m['por_local'][0]['disponible'] and rem_m2['en_camino'] == 0,
       'después de anular, Carapeguá tiene lo mismo que antes del envío')
    await salir(page)

    print('\n4. Llegada del envío, anulación, inventario e inicio (Tío, Paraguarí)')
    await ingresar(page, 'tio', 'tio123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    ok((await page.inner_text('.selector-local')).strip() == 'Paraguarí', 'la app del tío arranca en Paraguarí')
    ok(await page.locator('.tarjeta-envios .alerta-fila').count() == 1, 'el inicio de Paraguarí muestra el envío en camino')
    await foto(page, 'd16a_inicio_envio_en_camino')
    await page.click('.tarjeta-envios button:has-text("Llegó")')
    ok(await aviso(page, 'Llegada confirmada'), 'el tío confirma que llegó (ENV-0001)')
    await page.wait_for_timeout(600); await vista(page)
    t40 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-40', token=tok_tio)[0]
    ok([x['disponible'] for x in t40['por_local']] == [1, 2] and t40['en_camino'] == 0, f'talle 40 ahora: Carapeguá 1 y Paraguarí 2 ({t40["por_local"]})')
    await foto(page, 'd16b_inicio_paraguari')
    await page.click('.selector-local'); await page.wait_for_timeout(200)
    await foto(page, 'd16c_selector_local')
    await page.click('.menu-local button:has-text("Todos los locales")'); await vista(page)
    ok('Todos los locales' in await page.inner_text('.cab .sub'), 'con el selector se ve la suma de los locales')
    await ir(page, f'/compras/{e5["id"]}')
    await page.click('button:has-text("Anular entrada")')
    await page.click('.ventana-pie button:has-text("Anular entrada")')
    ok(await aviso(page, 'Escribí el motivo'), 'anular sin motivo no se permite')
    await page.fill('.ventana textarea', 'Se cargó dos veces por error')
    await page.wait_for_timeout(150); await foto(page, 'd14_anular_motivo')
    await page.click('.ventana-pie button:has-text("Anular entrada")')
    ok(await aviso(page, 'Entrada anulada'), 'entrada E-0005 anulada')
    await page.wait_for_selector('.sello-anulada'); await vista(page)
    sello = await page.inner_text('.sello-anulada')
    ok('Anulada por Tío' in sello and 'Se cargó dos veces' in sello, 'la anulación guarda quién, cuándo y por qué')
    await foto(page, 'd15_entrada_anulada', completa=True)
    stock43 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-43', token=tok_tio)[0]['fisico']
    ok(stock43 == 0, f'el stock vuelve a como estaba antes de la entrada anulada (talle 43: {stock43})')

    # un error inesperado en el equipo del tío queda registrado para soporte
    await page.evaluate("setTimeout(() => { throw new Error('Prueba de registro de errores') }, 0)")
    await page.wait_for_timeout(800)
    await ir(page, '/'); await foto(page, 'd16_inicio', completa=True)
    alertas = await page.inner_text('.metricas .metrica:has-text("Alertas")')
    ok(re.search(r'\d+', alertas) is not None, 'inicio muestra alertas de reposición: ' + alertas.replace('\n', ' '))
    await ir(page, '/productos'); await foto(page, 'd17_catalogo')
    await foto(page, 'd17b_catalogo_completo', completa=True)
    await page.fill('.filtros input[type=search]', 'camiseta'); await page.wait_for_timeout(400)
    ok(await page.locator('.producto').count() == 4, 'buscador del catálogo: "camiseta" → 4 productos')
    await page.fill('.filtros input[type=search]', '')
    await ir(page, '/inventario'); await foto(page, 'd18_inventario')
    await page.select_option('.filtros select >> nth=1', 'alerta'); await page.wait_for_timeout(300)
    await foto(page, 'd19_inventario_reponer')
    await ir(page, f'/productos/{negro["modelo_id"]}?color={negro["color_id"]}')
    await page.wait_for_selector('td:has-text("Anulación de entrada")')
    await foto(page, 'd20_ficha_movimientos', completa=True)
    await ir(page, '/compras'); await foto(page, 'd21_compras')
    await ir(page, '/envios'); await foto(page, 'd21b_envios')
    ok(await page.locator('tbody tr').count() == 2, 'la lista de envíos muestra ENV-0001 (recibido) y ENV-0002 (anulado)')
    await page.locator('tbody tr', has_text='ENV-0001').click(); await vista(page)
    ok('Llegó a Paraguarí' in await page.inner_text('.seguimiento'), 'el seguimiento muestra quién confirmó la llegada')
    await foto(page, 'd21c_envio_recibido', completa=True)
    await ir(page, '/compras/proveedores'); await foto(page, 'd22_proveedores')
    ok(await page.locator('tbody tr').count() == 2, 'proveedores: Distribuidora Asunción e Importadora del Este')
    await ir(page, '/ventas'); await foto(page, 'd23_ventas_pronto')

    print('\n4b. Pedido entre locales: Carapeguá le pide a Paraguarí')
    await salir(page)
    await ingresar(page, 'mama', 'mama123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    await ir(page, f'/productos/{negro["modelo_id"]}?color={negro["color_id"]}')
    ok(await page.locator('a:has-text("Pedir a Paraguarí")').count() == 1, 'la ficha ofrece "Pedir a Paraguarí" (allá hay de este color)')
    await page.click('a:has-text("Pedir a Paraguarí")'); await vista(page)
    ok(await page.locator('label.campo:has-text("Pedir a") select').input_value() == '2' and
       await page.locator('.recorrido select').nth(1).input_value() == '1', 'el pedido es de Carapeguá a Paraguarí, ya elegido')
    filas_p = await page.locator('tbody tr td.codigo, tbody tr .codigo').all_inner_texts()
    ok(sorted(filas_p) == ['BOT-0001-01-40', 'BOT-0001-01-41'], f'se precargan solo los talles que hay en Paraguarí: {sorted(filas_p)}')
    await page.locator('tbody tr', has_text='BOT-0001-01-40').locator('.input-cant').fill('1')
    await page.locator('tbody tr', has_text='BOT-0001-01-41').locator('.input-cant').fill('1')
    await page.fill('textarea', 'Cliente viene el sábado')
    await page.wait_for_timeout(150); await foto(page, 'd23b_pedido_nuevo', completa=True)
    await page.click('button[type=submit]:has-text("Hacer pedido")')
    await page.wait_for_selector('.encabezado .numero:has-text("PED-0001")', timeout=20000); await vista(page)
    ok(await aviso(page, 'quedaron apartadas en Paraguarí'), 'PED-0001 hecho: 2 unidades quedan apartadas en Paraguarí')
    ok(await page.locator('button:has-text("Cancelar pedido")').count() == 1 and await page.locator('button:has-text("Enviar a")').count() == 0,
       'quien pidió puede cancelarlo, pero el botón de mandar es para Paraguarí')
    await foto(page, 'd23c_pedido_pendiente', completa=True)
    t40 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-40', token=tok_mama)[0]
    ok(t40['por_local'][1]['reservado'] == 1 and t40['por_local'][1]['disponible'] == 1,
       f'en Paraguarí el talle 40 queda 1 apartado y 1 libre ({t40["por_local"][1]})')
    await salir(page)

    await ingresar(page, 'tio', 'tio123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    fila_p = page.locator('.tarjeta-pedidos .alerta-fila')
    ok(await fila_p.count() == 1 and 'Carapeguá pide 2 unidades' in await fila_p.inner_text(), 'al tío le aparece en Inicio: "Carapeguá pide 2 unidades"')
    await foto(page, 'd23d_inicio_pedido')
    await page.click('.tarjeta-pedidos a:has-text("Ver y mandar")'); await vista(page)
    ok(await page.locator('.input-cant').count() == 2, 'el tío ve lo pedido con la cantidad a mandar')
    await page.locator('tbody tr', has_text='BOT-0001-01-41').locator('.input-cant').fill('0')
    await page.wait_for_timeout(150); await foto(page, 'd23e_pedido_mandar', completa=True)
    await page.click('button:has-text("Enviar a Carapeguá")')
    ok(await aviso(page, 'en camino a Carapeguá'), 'el tío lo manda con un toque (solo el 40: el 41 no lo encontró)')
    await page.wait_for_selector('.chip:has-text("En camino")'); await vista(page)
    ok('se mandaron 1 de 2' in await page.inner_text('.seguimiento'), 'el seguimiento avisa que se mandó 1 de 2')
    t40 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-40', token=tok_tio)[0]
    t41 = api('GET', '/rest/v1/v_inventario?select=*&codigo=eq.BOT-0001-01-41', token=tok_tio)[0]
    ok(t40['por_local'][1] == {'local_id': 2, 'fisico': 1, 'reservado': 0, 'disponible': 1} and t40['en_camino'] == 1 and
       t41['por_local'][1]['reservado'] == 0, 'sale 1 del 40 de Paraguarí y lo apartado del 41 queda libre')
    ped1 = api('GET', '/rest/v1/v_pedidos?select=*&numero=eq.1', token=tok_tio)[0]
    rpc(tok_mama, 'recibir_envio', {'id': ped1['envio_id']})
    await page.reload(); await vista(page)
    ok(await page.locator('.encabezado .chip:has-text("Recibido")').count() == 1, 'cuando Carapeguá confirma la llegada, el pedido queda "Recibido"')
    await foto(page, 'd23f_pedido_recibido', completa=True)
    # otro pedido que Paraguarí no puede mandar
    ped2 = str(uuid.uuid4())
    rpc(tok_mama, 'crear_pedido', {'id': ped2, 'origen_id': 2, 'destino_id': 1, 'items': [{'variante_id': t41['id'], 'cantidad': 1}]})
    await ir(page, '/pedidos/' + ped2)
    await page.click('button:has-text("No se puede enviar")')
    await page.fill('.ventana textarea', 'Se vendió ayer')
    await page.click('.ventana-pie button:has-text("No se puede enviar")')
    ok(await aviso(page, 'cancelado'), 'PED-0002: el tío avisa que no puede, con motivo; lo apartado se libera')
    await page.wait_for_selector('.sello-anulada'); await vista(page)
    ok('Se vendió ayer' in await page.inner_text('.sello-anulada'), 'el pedido cancelado muestra quién, cuándo y por qué')
    await ir(page, '/envios?ver=pedidos'); await foto(page, 'd23g_lista_pedidos')
    ok(await page.locator('tbody tr').count() == 2, 'la pestaña Pedidos muestra PED-0001 (recibido) y PED-0002 (cancelado)')

    print('\n4c. Ventas (Mamá, Carapeguá)')
    await salir(page)
    await ingresar(page, 'mama', 'mama123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    ok(await page.locator('.acciones-grandes button:has-text("Nueva venta")').count() == 1, 'Inicio ofrece "Nueva venta"')
    await page.click('.acciones-grandes button:has-text("Nueva venta")'); await vista(page)
    # el ejemplo del documento: un pedido de 280.000 con seña de 100.000 y una cuota de 60.000
    await page.fill('.venta-items input[type=search]', 'argentina')
    await page.locator('.venta-items .resultados button', has_text='Talle M').first.click(); await agregado(page)
    ok(await page.locator('tbody tr .input-precio').count() == 1, 'la mamá (Precios y ganancias) puede cambiar el precio')
    await page.locator('tbody tr .input-precio').first.fill('280000')
    await page.locator('tbody tr .input-chico').first.fill('Promo de la semana')
    await page.fill('.selector-cliente input[type=search]', 'Juan Pérez')
    await page.locator('.selector-cliente .resultados button', has_text='como cliente nuevo').click()
    await page.fill('.ventana input[type=tel]', '0981 123 456')
    await page.click('.ventana-pie button:has-text("Guardar cliente")')
    ok(await aviso(page, 'Cliente Juan Pérez guardado'), 'el cliente nuevo se carga desde la misma venta')
    await page.click('.segmento button:has-text("Reservar")')
    await page.locator('.fila-pago input').first.fill('100000')
    await page.wait_for_timeout(200); await foto(page, 'd24_venta_nueva', completa=True)
    await page.click('button[type=submit]:has-text("Registrar reserva")')
    await page.wait_for_selector('.encabezado .numero:has-text("V-0001")', timeout=20000); await vista(page)
    ok(await aviso(page, 'queda debiendo Gs. 180.000'), 'V-0001 reservada con seña de 100.000: debe 180.000')
    await page.click('.cab .acciones button:has-text("Cobrar")')
    await page.fill('.ventana input[aria-label="Monto cobrado"]', '60000')
    await page.click('.ventana .segmento button:has-text("Transferencia")')
    await page.click('.ventana-pie button:has-text("Registrar cobro")')
    ok(await aviso(page, 'Queda debiendo Gs. 120.000'), 'segunda cuota de 60.000 por transferencia')
    await vista(page)
    cobros = await page.inner_text('.columna .tarjeta')
    ok(await page.locator('.fila-dinero').count() == 2 and 'Gs. 160.000' in cobros and 'Gs. 120.000' in cobros,
       'figuran dos pagos, Gs. 160.000 abonados y Gs. 120.000 pendientes (ejemplo del documento)')
    await page.click('.cab .acciones button:has-text("Entregar")')
    await page.click('.ventana .segmento button:has-text("Quincenal")')
    await page.fill('.ventana input[aria-label="Cantidad de cuotas"]', '2')
    await page.wait_for_timeout(150); await foto(page, 'd24b_entregar_con_plan')
    await page.click('.ventana-pie button:has-text("Confirmar entrega")')
    ok(await aviso(page, 'Entrega registrada'), 'se entrega debiendo, con plan quincenal')
    await vista(page)
    ok(await page.locator('.tabla-cuotas tbody tr').count() == 2 and 'Quincenal: 2 cuotas de Gs. 60.000' in await page.inner_text('#vista'),
       'el plan queda en 2 cuotas quincenales de Gs. 60.000')
    await foto(page, 'd25_venta_detalle', completa=True)

    # venta de mostrador: el cobro se completa solo con el total
    await ir(page, '/ventas/nueva')
    await page.fill('.venta-items input[type=search]', 'futsal')
    await page.locator('.venta-items .resultados button', has_text='Pro 5 Futsal · Talle 40').first.click(); await agregado(page)
    ok(await page.locator('.fila-pago input').first.input_value() != '', 'en una venta de mostrador el cobro ya viene con el total')
    await page.click('button[type=submit]:has-text("Registrar venta")')
    await page.wait_for_selector('.encabezado .numero:has-text("V-0002")', timeout=20000); await vista(page)
    ok(await page.locator('.encabezado .chip:has-text("Pagada")').count() == 1, 'V-0002 de mostrador: entregada y pagada en el acto')
    await page.click('.cab .acciones button:has-text("Cambio o devolución")')
    await page.locator('.ventana .fila-cambio .input-cant').first.fill('1')
    await page.fill('.ventana input[type=search]', 'futsal')
    await page.locator('.ventana .resultados button', has_text='Talle 41').first.click()
    await page.fill('.ventana input[placeholder="Ej. Le quedó chico"]', 'Le quedó chico')
    ok('Diferencia' in await page.inner_text('.ventana .resumen-venta'), 'el cambio por otro talle del mismo modelo no tiene diferencia')
    await page.wait_for_timeout(150); await foto(page, 'd26_cambio_talle')
    await page.click('.ventana-pie button:has-text("Registrar")')
    ok(await aviso(page, 'Cambio registrado'), 'cambio de talle 40 por 41 registrado')
    await vista(page)
    tok_m = token('mama', 'mama123')
    v2 = api('GET', '/rest/v1/v_ventas?select=*&numero=eq.2', token=tok_m)[0]
    movs = api('GET', f"/rest/v1/v_movimientos?select=*&venta_id=eq.{v2['id']}&order=creado_en.asc", token=tok_m)
    ok(movs[0]['tipo'] == 'venta_mostrador' and sorted((m['tipo'], m['d_fisico']) for m in movs) == [('cambio', -1), ('devolucion', 1), ('venta_mostrador', -1)],
       f'el historial de stock muestra la venta, la devolución del 40 y la salida del 41 ({[m["tipo"] for m in movs]})')

    # reserva con seña que se cancela: el dinero queda para devolver hasta que se registra la devolución
    ana, v3 = str(uuid.uuid4()), str(uuid.uuid4())
    rpc(tok_m, 'guardar_cliente', {'id': ana, 'nombre': 'Ana Gómez', 'telefono': '0972 333 444'})
    hay_c = [v for v in api('GET', '/rest/v1/v_inventario?select=*&order=codigo.asc', token=tok_m) if v['por_local'][0]['disponible'] > 0]
    rpc(tok_m, 'crear_venta', {'id': v3, 'local_id': 1, 'cliente_id': ana, 'items': [{'variante_id': hay_c[0]['id'], 'cantidad': 1}],
                               'pagos': [{'monto': 50000, 'medio': 'efectivo'}]})
    await ir(page, '/ventas/' + v3)
    await page.click('.cab .acciones button:has-text("Cancelar reserva")')
    await page.fill('.ventana textarea', 'El cliente ya no lo quiere')
    await page.click('.ventana-pie button:has-text("Cancelar reserva")')
    ok(await aviso(page, 'devolverle Gs. 50.000'), 'al cancelar la reserva, la seña queda para devolver')
    await vista(page)
    ok(await page.locator('.nota:has-text("Falta devolverle Gs. 50.000")').count() == 1, 'la venta avisa que falta devolver el dinero')
    await page.click('.cab .acciones button:has-text("Devolver dinero")')
    await page.click('.ventana-pie button:has-text("Registrar devolución")')
    ok(await aviso(page, 'Devolución registrada'), 'la devolución se registra con monto, medio y quién la hizo')
    await vista(page)
    ok(await page.locator('.nota:has-text("Falta devolverle")').count() == 0 and await page.locator('.fila-dinero.devolucion').count() == 1,
       'el cobro original se conserva y la devolución queda aparte')

    await ir(page, '/ventas'); await foto(page, 'd27_ventas')
    ok(await page.locator('tbody tr').count() == 3, 'la lista muestra las 3 ventas')
    await ir(page, '/clientes'); await page.locator('tbody tr', has_text='Juan Pérez').click(); await vista(page)
    ok('Gs. 120.000' in await page.inner_text('.metricas'), 'la ficha de Juan Pérez muestra lo que debe: Gs. 120.000')
    await foto(page, 'd28_cliente', completa=True)
    await ir(page, '/caja')
    netos = sum(v['neto'] for v in api('GET', '/rest/v1/v_ventas?select=*&local_id=eq.1', token=tok_m))
    cobrado = await page.locator('.metrica', has_text='Cobrado').locator('strong').inner_text()
    ok(cobrado == 'Gs. ' + f'{netos + 50000:,}'.replace(',', '.'), f'la caja del día suma lo cobrado: {cobrado}')
    await foto(page, 'd29_caja', completa=True)
    await ir(page, '/')
    ok(await page.locator('.tarjeta:has-text("Ventas de hoy") .mini-metricas').count() == 1, 'Inicio muestra las ventas de hoy')
    await foto(page, 'd30_inicio_ventas', completa=True)
    await salir(page)

    print('\n4d. Vendedora sin permiso de precios')
    await ingresar(page, 'vende', 'vende123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    await ir(page, '/ventas/nueva')
    await page.fill('.venta-items input[type=search]', 'futsal')
    await page.locator('.venta-items .resultados button').first.click(); await agregado(page)
    ok(await page.locator('tbody tr .input-precio').count() == 0, 'la vendedora ve el precio de lista, sin poder cambiarlo')
    tok_v = token('vende', 'vende123')
    try:
        rpc(tok_v, 'crear_venta', {'id': str(uuid.uuid4()), 'local_id': 1, 'entregar': True,
                                   'items': [{'variante_id': hay_c[0]['id'], 'cantidad': 1, 'precio': 1000}], 'pagos': [{'monto': 1000, 'medio': 'efectivo'}]})
        ok(False, 'la base no deja a la vendedora cambiar el precio')
    except Exception as e:
        ok('Precios y ganancias' in str(e), 'la base tampoco la deja cambiar el precio aunque lo intente por fuera de la app')
    ok(await page.locator('.nav a:has-text("Usuarios")').count() == 0, 'la vendedora no ve Usuarios')
    await page.goto(BASE + '#/'); await vista(page)
    await salir(page)
    await etiquetas_y_lector(page)
    await quitar_talles(page)
    await ingresar(page, 'tio', 'tio123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)

    print('\n5. Contraseña propia (Tío)')
    await page.click('.barra .avatar'); await page.click('.menu-usuario button:has-text("Cambiar mi contraseña")')
    claves = page.locator('.ventana input[type=password]')
    await claves.nth(0).fill('noesesta'); await claves.nth(1).fill('tioNuevo1'); await claves.nth(2).fill('tioNuevo1')
    await page.click('.ventana-pie button:has-text("Guardar")')
    ok(await aviso(page, 'La contraseña actual no es correcta'), 'con la contraseña actual equivocada no se cambia')
    await claves.nth(0).fill('tio123')
    await page.wait_for_timeout(150); await foto(page, 'd24_cambiar_clave')
    await page.click('.ventana-pie button:has-text("Guardar")')
    ok(await aviso(page, 'tu contraseña cambió'), 'contraseña cambiada')
    await salir(page)
    await ingresar(page, 'tio', 'tio123'); await page.wait_for_selector('.error-caja:not([hidden])')
    ok(True, 'la contraseña vieja ya no entra')
    await page.fill('#clave', 'tioNuevo1'); await page.click('.ingreso-caja button[type=submit]')
    await page.wait_for_selector('h1:has-text("Resumen del día")')
    ok(True, 'entra con la contraseña nueva')

    print('\n6. Sin internet (la app abre igual, con los datos guardados)')
    await page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=15000)
    await ctx.set_offline(True)
    await page.reload(); await vista(page)
    texto = await page.inner_text('body')
    ok('Resumen del día' in texto and 'Sin internet' in await page.inner_text('.banda-red'),
       'sin internet: abre la app con los datos guardados y lo avisa en la banda de arriba')
    await foto(page, 'd25_sin_conexion')
    await ir(page, '/inventario')
    ok('Phantom' in await page.locator('#vista').text_content(), 'sin internet se ven las pantallas abiertas antes (inventario)')
    await ctx.set_offline(False)
    await page.wait_for_selector('.banda-red', state='hidden', timeout=30000)
    ok(True, 'al volver internet, la banda se va sola y la pantalla se recarga con los datos nuevos')
    await salir(page)

    print('\n7. Soporte: registro de errores (Lolo)')
    await ingresar(page, 'lolo', 'lolo123'); await page.wait_for_selector('h1:has-text("Resumen del día")')
    await ir(page, '/soporte')
    fila = page.locator('.error-fila', has_text='Prueba de registro de errores')
    ok(await fila.count() == 1, 'el error del equipo del tío aparece en Soporte')
    ok('Tío' in await fila.inner_text(), 'muestra quién lo tuvo, en qué pantalla y en qué equipo')
    await fila.locator('.error-cab').click(); await page.wait_for_timeout(150)
    await foto(page, 'd26_soporte')
    await page.click('button:has-text("Copiar informe")')
    ok(await aviso(page, 'Informe copiado'), '"Copiar informe" funciona')
    texto = await page.evaluate('navigator.clipboard.readText()')
    ok('Prueba de registro de errores' in texto and 'Equipo:' in texto, 'el informe trae el error, el equipo y la versión')
    # prueba de fluidez del documento (acá se acorta a 4 s; en el local dura 30 s)
    await page.evaluate("window.__segundosPrueba = 4")
    await page.click('button:has-text("Probar catálogo")')
    await page.wait_for_selector('.prueba-fluidez', timeout=15000)
    await page.wait_for_timeout(1500); await foto(page, 'd27_fluidez_midiendo', sin_avisos=False)
    await page.wait_for_selector('.ventana .resultado-fluidez', timeout=30000)
    await page.wait_for_timeout(200); await foto(page, 'd28_fluidez_resultado')
    ok('cuadros perdidos' in await page.inner_text('.ventana'), 'la prueba de fluidez mide la frecuencia, los cuadros perdidos y las pausas')
    await page.click('.ventana-pie button:has-text("Listo")')
    await page.wait_for_selector('h1:has-text("Soporte")'); await vista(page)
    ok(await page.locator('td:has-text("Catálogo")').count() == 1, 'el resultado queda guardado con el equipo y la fecha')
    await foto(page, 'd29_soporte_pruebas', completa=True)
    await ctx.close()


def psql(base, sql):
    """Cambia la base de prueba directamente (para armar casos que la app ya no deja crear)."""
    subprocess.run(['psql', '-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', base, '-qAtc', sql], check=True)


async def quitar_talles(page):
    print('\n4f. Quitar y volver a poner talles (Lolo)')
    await ingresar(page, 'lolo', 'lolo123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    tok_l = token('lolo', 'lolo123')
    inv = api('GET', '/rest/v1/v_inventario?select=*&activo=is.true&order=codigo.asc', token=tok_l)
    por_color = {}
    for v in inv:
        por_color.setdefault(v['color_id'], []).append(v)
    # un color con un talle sin stock (ni en camino) y otro con stock
    color, vs = next((c, l) for c, l in por_color.items()
                     if any(v['fisico'] == 0 and not v['en_camino'] for v in l) and any(v['fisico'] > 0 for v in l))
    libre = next(v for v in vs if v['fisico'] == 0 and not v['en_camino'])
    lleno = next(v for v in vs if v['fisico'] > 0)
    fila = lambda v: page.locator('.tabla-talles tbody tr', has_text=v['codigo'])
    await ir(page, f"/productos/{libre['modelo_id']}/editar")
    ok(await page.locator('.tabla-talles input[type=checkbox]').count() == 0, 'los talles ya no tienen la casilla "Activo"')
    await fila(lleno).locator('button[aria-label^="Quitar el talle"]').click()
    ok(await aviso(page, 'no se puede quitar mientras tenga stock', 3000) and await fila(lleno).count() == 1,
       f"un talle con stock ({lleno['codigo']}) no se puede quitar")
    await fila(libre).locator('button[aria-label^="Quitar el talle"]').click()
    ok(await fila(libre).count() == 0 and await page.locator('.talles-quitados button', has_text=str(libre['talle'])).count() == 1,
       f"un talle sin stock ({libre['codigo']}) se quita y queda para volver a ponerlo")
    await foto(page, 'd34_talle_quitado', completa=True)
    await page.click('button:has-text("Guardar producto")'); await vista(page)
    quitado = next(v for v in api('GET', f"/rest/v1/v_inventario?select=*&id=eq.{libre['id']}", token=tok_l))
    ok(quitado['activo'] is False and await page.locator('tr', has_text=libre['codigo']).locator('.chip', has_text='Quitado').count() == 1,
       'al guardar, la ficha lo muestra como "Quitado"')
    await ir(page, '/compras/nueva')
    await page.fill('.buscador input', libre['codigo']); await page.wait_for_timeout(300)
    ok(await page.locator('.resultados button', has_text=libre['codigo']).count() == 0, 'un talle quitado no aparece en Nueva entrada')
    # se vuelve a poner escribiéndolo de nuevo (o tocando su botón)
    await ir(page, f"/productos/{libre['modelo_id']}/editar")
    bloque = page.locator('.color-bloque', has=page.locator('.talles-quitados button', has_text=str(libre['talle'])))
    await bloque.locator('.agregar-talles input').first.fill(str(libre['talle']))
    await bloque.locator('button:has-text("Agregar talles")').click()
    ok(await fila(libre).count() == 1, 'escribir de nuevo un talle quitado lo vuelve a poner (mismo código)')
    await page.click('button:has-text("Guardar producto")'); await vista(page)
    ok(next(v for v in api('GET', f"/rest/v1/v_inventario?select=*&id=eq.{libre['id']}", token=tok_l))['activo'] is True, 'al guardar, vuelve a venderse')
    # lo que quedó quitado con stock (antes se podía con la casilla) se repone al editar
    psql('fbe2e', f"update variantes set activo = false where id = '{lleno['id']}'")
    await ir(page, f"/productos/{lleno['modelo_id']}/editar")
    ok(await page.locator('.nota', has_text='se volvieron a poner').count() == 1 and await fila(lleno).count() == 1,
       'un talle quitado con stock vuelve solo al editar, con un aviso')
    await page.click('button:has-text("Guardar producto")'); await vista(page)
    ok(next(v for v in api('GET', f"/rest/v1/v_inventario?select=*&id=eq.{lleno['id']}", token=tok_l))['activo'] is True, 'al guardar queda activo con su stock')
    await salir(page)


async def etiquetas_y_lector(page):
    print('\n4e. Etiquetas con código de barras y lector (Mamá, Carapeguá)')
    await ingresar(page, 'mama', 'mama123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    tok_m = token('mama', 'mama123')
    inv = api('GET', '/rest/v1/v_inventario?select=*&activo=is.true&order=codigo.asc', token=tok_m)
    fis = lambda v: next((x['fisico'] for x in v['por_local'] if x['local_id'] == 1), 0)
    disp = lambda v: next((x['disponible'] for x in v['por_local'] if x['local_id'] == 1), 0)
    # un color con stock en Carapeguá en al menos dos talles
    colores = {}
    for v in inv:
        colores.setdefault(v['color_id'], []).append(v)
    color, vs = next((c, l) for c, l in colores.items() if sum(1 for v in l if fis(v) > 0) >= 2)
    esperados = [barras(v['codigo']) for v in vs for _ in range(fis(v))]
    await ir(page, f"/productos/{vs[0]['modelo_id']}?color={color}")
    await page.click('a:has-text("Imprimir etiquetas")'); await vista(page)
    ok(await page.locator('.tarjeta-cab .acciones', has_text=re.compile(rf'^{len(esperados)} etiquetas')).count() == 1,
       f'desde la ficha: una etiqueta por cada unidad que hay en Carapeguá ({len(esperados)})')
    ok(await page.locator('label.campo:has-text("Formato") select').input_value() == 'r40x20', 'viene elegido el rollo de 4 × 2 cm')
    await page.select_option('label.campo:has-text("Formato") select', 'a4_21'); await page.wait_for_timeout(250)
    await foto(page, 'd31_etiquetas_hoja', completa=True)
    en_hoja = await barras_en_pantalla(page, '.previa .pagina-hoja')
    ok(en_hoja == esperados, f'los códigos de barras de la hoja se leen y son los de cada talle: {en_hoja[:3]}…')
    # rollo térmico: un PDF de una etiqueta por página, leído a 203 y 300 puntos por pulgada
    async def pdf_rollo(nombre):
        await page.click(f'button:has-text("Imprimir {len(esperados)} etiquetas")')
        ruta = os.path.join(OUT, nombre)
        await page.pdf(path=ruta, prefer_css_page_size=True, print_background=True)
        info = subprocess.run(['pdfinfo', ruta], capture_output=True, text=True).stdout
        medida = tuple(round(float(x) / 72 * 25.4) for x in re.search(r'Page size:\s+([\d.]+) x ([\d.]+)', info).groups())
        return ruta, int(re.search(r'Pages:\s+(\d+)', info).group(1)), medida
    await page.select_option('label.campo:has-text("Formato") select', 'r40x20'); await page.wait_for_timeout(250)
    await foto(page, 'd32_etiquetas_rollo', completa=True)
    await page.evaluate("() => { window.__impresiones = 0; window.print = () => { window.__impresiones++ } }")
    pdf, paginas, medida = await pdf_rollo('etiquetas_rollo_4x2.pdf')
    ok(await page.evaluate('window.__impresiones') == 1, 'el botón abre la ventana de impresión')
    ok(paginas == len(esperados) and medida == (40, 20), f'rollo de 4 × 2 cm: una página de {medida[0]} × {medida[1]} mm por etiqueta ({paginas})')
    for ppp in (203, 300):
        leidos = barras_en_pdf(pdf, ppp)
        ok(leidos == esperados, f'rollo de 4 × 2 cm impreso a {ppp} ppp: el lector lee todas las etiquetas ({sum(1 for x in leidos if x)} de {len(esperados)})')
    await page.click('label.casilla:has-text("Imprimir girada")'); await page.wait_for_timeout(250)
    pdf, paginas, medida = await pdf_rollo('etiquetas_rollo_4x2_girada.pdf')
    leidos = barras_en_pdf(pdf, 203, girar=True)
    ok(medida == (20, 40) and leidos == esperados,
       f'girada (rollo angosto): páginas de {medida[0]} × {medida[1]} mm y se lee ({sum(1 for x in leidos if x)} de {len(esperados)})')
    await page.click('label.casilla:has-text("Imprimir girada")')
    await page.select_option('label.campo:has-text("Formato") select', 'r50x25'); await page.wait_for_timeout(250)
    pdf, paginas, medida = await pdf_rollo('etiquetas_rollo_5x25.pdf')
    leidos = barras_en_pdf(pdf, 203)
    ok(medida == (50, 25) and leidos == esperados, f'rollo de 5 × 2,5 cm impreso a 203 ppp: se lee ({sum(1 for x in leidos if x)} de {len(esperados)})')
    # hoja A4 ya usada en parte: empieza en la etiqueta 5
    await page.select_option('label.campo:has-text("Formato") select', 'a4_21')
    await page.fill('label.campo:has-text("Empezar en la etiqueta") input', '5'); await page.wait_for_timeout(250)
    ok(await page.locator('.previa .etq-vacia').count() == 4, 'en una hoja usada en parte se saltean las primeras 4')
    await page.click(f'button:has-text("Imprimir {len(esperados)} etiquetas")')
    pdf = os.path.join(OUT, 'etiquetas_hoja.pdf')
    await page.pdf(path=pdf, prefer_css_page_size=True, print_background=True)
    cajas = [(7.25 + (k % 3) * 66, 15.15 + (k // 3) * 38.1, 7.25 + (k % 3) * 66 + 63.5, 15.15 + (k // 3) * 38.1 + 38.1) for k in range(4, 4 + len(esperados))]
    leidos = barras_en_pdf(pdf, 300, cajas)
    ok(leidos == esperados, f'hoja A4 impresa a 300 ppp: cada etiqueta en su lugar y legible ({sum(1 for x in leidos if x)} de {len(esperados)})')
    await page.fill('label.campo:has-text("Empezar en la etiqueta") input', '1')

    # lector: en Inicio abre la venta con el artículo
    con_stock = [v for v in inv if disp(v) >= 1]
    a, b = con_stock[0], next(v for v in con_stock if v['id'] != con_stock[0]['id'])
    await ir(page, '/')
    await escanear(page, barras(a['codigo']))
    await vista(page)
    ok('#/ventas/nueva' in page.url and await page.locator('.tabla-venta tbody tr[data-id]', has_text=a['codigo']).count() == 1,
       f"escanear {barras(a['codigo'])} en Inicio abre Nueva venta con {a['codigo']}")
    nota = page.locator('label.campo:has-text("Nota") textarea')
    await nota.click(); await page.keyboard.type('Lo retira mañana', delay=110)
    await escanear(page, barras(b['codigo']))
    ok(await nota.input_value() == 'Lo retira mañana' and '#/ventas/nueva' in page.url
       and await page.locator('.tabla-venta tbody tr[data-id]').count() == 2,
       'escanear con el cursor en la nota agrega el artículo, no ensucia la nota ni registra la venta')
    medio = page.locator('.fila-pago select').first
    await medio.select_option('transferencia'); await medio.focus()
    await escanear(page, barras(b['codigo']))
    ok(await medio.input_value() == 'transferencia', 'escanear con el medio de pago elegido no lo cambia')
    for _ in range(disp(b) - 1):
        await escanear(page, compacto(b['codigo']))   # también se lee el código entero, con la categoría
    ok(await aviso(page, 'ya están todos en la venta', 3000), 'si se escanea más de lo que hay, avisa')
    ok(await page.locator('.tabla-venta tbody tr[data-id]', has_text=b['codigo']).locator('.input-cant').input_value() == str(disp(b)),
       f"cada escaneo suma uno, hasta lo que hay ({disp(b)})")
    await page.evaluate("() => document.body.dispatchEvent(new Event('keydown', { bubbles: true }))")   # como el autocompletado de Chrome
    await escanear(page, '7891234567895')
    ok(await aviso(page, 'no es de una etiqueta', 3000), 'un código de fábrica avisa que no es una etiqueta del local')
    await page.fill('.venta-items input[type=search]', compacto(a['codigo']).lower())
    await page.wait_for_selector('.venta-items .resultados:not([hidden]) button')
    ok(a['codigo'] in await page.locator('.venta-items .resultados button').first.inner_text(), 'el buscador encuentra el código escrito sin guiones')
    await page.fill('.venta-items input[type=search]', '')
    await foto(page, 'd33_venta_escaneada')
    # en una entrada, cada caja escaneada suma una unidad
    await ir(page, '/compras/nueva')
    await escanear(page, barras(a['codigo'])); await escanear(page, barras(a['codigo']))
    ok(await page.locator('tbody tr[data-id] .input-cant').first.input_value() == '2', 'en Nueva entrada, escanear dos veces suma 2')
    # sin stock en el local: abre la ficha
    sin = next((v for v in inv if disp(v) == 0), None)
    if sin:
        await ir(page, '/')
        await escanear(page, barras(sin['codigo'])); await vista(page)
        ok(f"#/productos/{sin['modelo_id']}" in page.url and await aviso(page, 'disponible en Carapeguá', 3000),
           'sin stock en el local, el escaneo abre la ficha y avisa')
    # desde una entrada: una etiqueta por unidad recibida
    compra = api('GET', '/rest/v1/v_compras?select=*&anulada_en=is.null&order=numero.desc&limit=1', token=tok_m)[0]
    det = rpc(tok_m, 'detalle_compra', {'id': compra['id']})
    await ir(page, f"/compras/{compra['id']}")
    await page.click('a:has-text("Imprimir etiquetas")'); await vista(page)
    n = sum(i['cantidad'] for i in det['items'])
    ok(await page.locator('.tarjeta-cab .acciones', has_text=re.compile(rf'^{n} etiqueta')).count() == 1, f'desde una entrada: una etiqueta por unidad recibida ({n})')
    await salir(page)


async def sin_desborde(page, donde):
    ancho = await page.evaluate('document.documentElement.scrollWidth')
    ok(ancho <= 412, f'{donde}: sin desplazamiento horizontal ({ancho}px)')


async def movil(nav):
    print('\n8. Celular Android (412×915)')
    ctx = await nav.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                locale='es-PY', timezone_id='America/Asuncion')
    page = await ctx.new_page(); escuchar(page); PAGINAS.append(page)
    await page.goto(BASE); await page.wait_for_selector('.ingreso-caja'); await page.wait_for_timeout(300)
    await foto(page, 'm01_ingreso')
    await ingresar(page, 'lolo', 'lolo123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    await foto(page, 'm02_inicio'); await sin_desborde(page, 'inicio')
    await foto(page, 'm02b_inicio_completo', completa=True)
    await ir(page, '/productos'); await foto(page, 'm03_catalogo'); await sin_desborde(page, 'catálogo')
    await page.locator('.producto').first.click(); await vista(page)
    await foto(page, 'm04_ficha'); await foto(page, 'm04b_ficha_completa', completa=True); await sin_desborde(page, 'ficha')
    await ir(page, '/inventario'); await foto(page, 'm05_inventario'); await sin_desborde(page, 'inventario')
    await ir(page, '/compras/nueva')
    await page.locator('.buscador input[type=search]').fill('phantom 41')
    await page.wait_for_selector('.resultados:not([hidden]) button'); await page.locator('.buscador input[type=search]').press('Enter')
    await page.wait_for_timeout(200); await foto(page, 'm06_nueva_entrada', completa=True)
    await sin_desborde(page, 'nueva entrada')
    await ir(page, '/compras'); await foto(page, 'm07_compras'); await sin_desborde(page, 'compras')
    await page.locator('tbody tr').first.click(); await vista(page)
    await foto(page, 'm07b_entrada_detalle', completa=True); await sin_desborde(page, 'detalle de entrada')
    vigente = api('GET', '/rest/v1/v_compras?select=*&anulada_en=is.null&order=numero.desc&limit=1', token=token('lolo', 'lolo123'))[0]['id']
    await ir(page, f'/compras/{vigente}'); await page.click('a:has-text("Imprimir etiquetas")'); await vista(page)
    await foto(page, 'm07f_etiquetas', completa=True); await sin_desborde(page, 'etiquetas')
    tok_t = token('tio', 'tioNuevo1')
    hay_c = [v for v in api('GET', '/rest/v1/v_inventario?select=*&order=codigo.asc', token=tok_t) if v['por_local'][0]['disponible'] > 0]
    ped3 = str(uuid.uuid4())
    rpc(tok_t, 'crear_pedido', {'id': ped3, 'origen_id': 1, 'destino_id': 2, 'nota': 'Para un cliente de Paraguarí',
                                'items': [{'variante_id': hay_c[0]['id'], 'cantidad': 1}, {'variante_id': hay_c[1]['id'], 'cantidad': 1}]})
    await ir(page, '/'); await foto(page, 'm07c_inicio_pedido')
    ok(await page.locator('.tarjeta-pedidos a:has-text("Ver y mandar")').count() == 1, 'en el celular, Carapeguá ve el pedido de Paraguarí para mandar')
    await page.click('.tarjeta-pedidos a:has-text("Ver y mandar")'); await vista(page)
    await foto(page, 'm07d_pedido_mandar', completa=True); await sin_desborde(page, 'pedido')
    await ir(page, '/envios?ver=pedidos'); await foto(page, 'm07e_pedidos'); await sin_desborde(page, 'lista de pedidos')
    ok(await page.locator('.nav-movil a:has-text("Ventas")').count() == 1, 'en el celular, Ventas está en la barra de abajo')
    await ir(page, '/ventas'); await foto(page, 'm09_ventas'); await sin_desborde(page, 'ventas')
    await page.locator('tbody tr', has_text='Juan Pérez').first.click(); await vista(page)
    await foto(page, 'm10_venta', completa=True); await sin_desborde(page, 'detalle de venta')
    await page.click('.cab .acciones button:has-text("Cobrar")'); await page.wait_for_timeout(300)
    await foto(page, 'm10b_cobrar'); await sin_desborde(page, 'ventana de cobro')
    await page.click('.ventana-pie button:has-text("Cancelar")'); await page.wait_for_timeout(250)
    await ir(page, '/ventas/nueva')
    await page.fill('.venta-items input[type=search]', 'runner')
    await page.wait_for_selector('.venta-items .resultados:not([hidden]) button'); await page.locator('.venta-items input[type=search]').press('Enter')
    await page.wait_for_timeout(200); await foto(page, 'm11_venta_nueva', completa=True); await sin_desborde(page, 'nueva venta')
    await ir(page, '/clientes'); await page.locator('tbody tr', has_text='Juan Pérez').click(); await vista(page)
    await foto(page, 'm12_cliente', completa=True); await sin_desborde(page, 'ficha de cliente')
    await ir(page, '/caja'); await foto(page, 'm13_caja', completa=True); await sin_desborde(page, 'caja')
    await page.click('.nav-movil button:has-text("Más")'); await page.wait_for_timeout(200)
    await foto(page, 'm08_menu_mas')
    await page.click('.hoja-mas a:has-text("Usuarios")'); await vista(page)
    await foto(page, 'm09_usuarios', completa=True)
    await page.locator('tr', has_text='@mama').locator('button:has-text("Editar")').click(); await page.wait_for_timeout(300)
    await foto(page, 'm10_editar_usuario')
    await page.click('.ventana-pie button:has-text("Cancelar")')
    await sin_desborde(page, 'usuarios')
    await salir(page, movil=True)
    await ctx.close()


def consulta(sql):
    """Lee de la base de prueba (una fila por línea, columnas separadas por |)."""
    p = subprocess.run(['psql', '-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', 'fbe2e', '-qAtc', sql], check=True, capture_output=True, text=True)
    return [l.split('|') for l in p.stdout.strip().splitlines() if l]


async def sin_internet(nav):
    print('\n9. Trabajo sin internet (la caja de Carapeguá y otro celular)')
    from zoneinfo import ZoneInfo
    from datetime import datetime
    hoy_py = datetime.now(ZoneInfo('America/Asuncion')).strftime('%Y-%m-%d')
    opciones = dict(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True,
                    locale='es-PY', timezone_id='America/Asuncion')
    tok_m, tok_v = token('mama', 'mama123'), token('vende', 'vende123')
    disp = lambda v: next((x['disponible'] for x in v['por_local'] if x['local_id'] == 1), 0)
    inventario = lambda: {v['id']: v for v in api('GET', '/rest/v1/v_inventario?select=*&order=codigo.asc', token=tok_m)}
    con_sw = "navigator.serviceWorker && navigator.serviceWorker.controller !== null"
    pendientes_js = "async () => (await (await import('./js/sinred.js')).cola()).length"

    # ---- la caja de Carapeguá (Mamá): con internet elige este celular como caja y usa la app como siempre
    ctx = await nav.new_context(**opciones)
    page = await ctx.new_page(); escuchar(page); PAGINAS.append(page)
    await ingresar(page, 'mama', 'mama123'); await page.wait_for_selector('h1:has-text("Resumen del día")'); await vista(page)
    await page.wait_for_function(con_sw, timeout=15000)
    await page.click('.nav-movil button:has-text("Más")'); await page.click('.hoja-mas a:has-text("Sin internet")'); await vista(page)
    await page.fill('input[aria-label="Nombre de este equipo"]', 'Celular de la caja')
    await page.locator('.caja-local', has_text='Carapeguá').locator('button:has-text("Usar este equipo")').click()
    ok(await aviso(page, 'en Carapeguá vende este equipo'), 'este celular queda como la caja de Carapeguá')
    await page.wait_for_selector('.caja-local:has-text("Carapeguá") .chip:has-text("Este equipo")')
    caja = api('GET', '/rest/v1/locales?select=*&id=eq.1', token=tok_m)[0]
    ok(caja['caja_nombre'] == 'Celular de la caja' and bool(caja['caja_equipo']), 'en la base, Carapeguá tiene su caja con el nombre del equipo')
    await page.wait_for_timeout(300); await foto(page, 's01_sin_internet', completa=True); await sin_desborde(page, 'sin internet')
    for r in ['/inventario', '/productos', '/ventas', '/ventas/nueva', '/compras', '/compras/nueva', '/caja', '/']:
        await ir(page, r)        # cada pantalla deja su copia en el celular
    # las miniaturas de todo el catálogo quedan en el celular, aunque no se hayan visto
    esperadas = len({f['foto'] for f in api('GET', '/rest/v1/v_catalogo?select=*', token=tok_m) if f.get('foto')})
    try:
        await page.wait_for_function("""async n => { const c = await caches.open('fbstore-fotos');
            return (await c.keys()).filter(k => k.url.includes('_t.')).length >= n; }""", arg=esperadas, timeout=20000)
        guardadas = True
    except Exception:
        guardadas = False
    ok(guardadas, f'las miniaturas de todo el catálogo ({esperadas}) quedan guardadas en el celular')

    # ---- otro celular de Carapeguá (Vero), abierto después de elegir la caja
    ctx2 = await nav.new_context(**opciones)
    otro = await ctx2.new_page(); escuchar(otro); PAGINAS.append(otro)
    await ingresar(otro, 'vende', 'vende123'); await otro.wait_for_selector('h1:has-text("Resumen del día")'); await vista(otro)
    await otro.wait_for_function(con_sw, timeout=15000)
    await ir(otro, '/ventas/nueva'); await ir(otro, '/')

    inv = inventario()
    con = sorted([v for v in inv.values() if v['activo'] and disp(v) >= 1], key=lambda v: (-disp(v), v['codigo']))
    a = con[0]                                                                    # se vende en el mostrador
    b = next(v for v in con if v['modelo_id'] != a['modelo_id'])                  # se reserva a un cliente nuevo
    c = next(v for v in con if v['id'] not in (a['id'], b['id']))                 # alguien con internet la vende mientras tanto
    e = next(v for v in inv.values() if v['activo'] and v['id'] not in (a['id'], b['id'], c['id']))   # llega mercadería

    # ---- se corta internet
    await ctx.set_offline(True); await ctx2.set_offline(True)
    await ir(page, '/inventario')
    banda = await page.inner_text('.banda-red')
    ok(await page.locator('.banda-red.sin').is_visible() and 'Sin internet' in banda and 'datos guardados hoy a las' in banda,
       'sin señal: la banda de arriba lo avisa y dice de cuándo son los datos')
    await foto(page, 's02_inventario_sin_internet')
    await ir(page, '/productos')
    ok(await page.evaluate("[...document.querySelectorAll('#vista img')].some(i => i.naturalWidth > 0)"), 'las fotos que ya se vieron se ven sin internet')
    await ir(page, f"/productos/{a['modelo_id']}?color={a['color_id']}")
    ok(a['codigo'] in await page.locator('#vista').text_content(), 'la ficha de un producto que no se había abierto se arma con la copia (talles y códigos)')
    await foto(page, 's03_ficha_sin_internet', completa=True)

    # venta cobrada en el momento, con el lector
    await ir(page, '/')
    await escanear(page, barras(a['codigo'])); await vista(page)
    ok('#/ventas/nueva' in page.url and await page.locator('.tabla-venta tbody tr[data-id]', has_text=a['codigo']).count() == 1,
       'sin internet, el lector abre Nueva venta con el artículo (lo busca en la copia)')
    ok('la venta queda guardada en este equipo' in await page.inner_text('#vista'), 'Nueva venta avisa que se guarda en el celular (es la caja)')
    await page.click('button:has-text("Cobra todo")')
    await page.wait_for_timeout(150); await foto(page, 's04_venta_sin_internet', completa=True)
    await page.click('button[type=submit]:has-text("Registrar venta")')
    ok(await aviso(page, 'Venta guardada en este equipo'), 'la venta cobrada queda guardada en el celular')
    await page.wait_for_selector('h1:has-text("Ventas")'); await vista(page)
    ok(await page.locator('.pendientes .alerta-fila').count() == 1, 'en Ventas aparece "Hechas sin internet" con la venta, sin número todavía')

    # reserva con seña a un cliente nuevo
    await ir(page, '/ventas/nueva')
    await escanear(page, barras(b['codigo']))
    await page.fill('.selector-cliente input[type=search]', 'Rosa Sin Señal')
    await page.locator('.selector-cliente .resultados button', has_text='como cliente nuevo').click()
    await page.fill('.ventana input[type=tel]', '0982 000 111')
    await page.click('.ventana-pie button:has-text("Guardar cliente")')
    ok(await aviso(page, 'Cliente Rosa Sin Señal guardado en este equipo'), 'el cliente nuevo también se guarda sin internet')
    await page.click('.segmento button:has-text("Reservar")')
    await page.locator('.fila-pago input').first.fill('50000')
    await page.click('button[type=submit]:has-text("Registrar reserva")')
    ok(await aviso(page, 'Reserva guardada en este equipo'), 'la reserva con seña al cliente nuevo queda guardada')
    # la app se cierra y se vuelve a abrir sin señal: sigue siendo la caja y sabe lo que espera
    await page.reload(); await vista(page)
    ok('esperan para subirse' in await page.inner_text('.banda-red'), 'al recargar sin internet, la app abre igual y sigue sabiendo lo que espera')

    # mientras tanto, Vero (con internet en la computadora) vende todo lo que había de un artículo, y la caja vende uno más
    rpc(tok_v, 'crear_venta', {'id': str(uuid.uuid4()), 'local_id': 1, 'entregar': True,
                               'items': [{'variante_id': c['id'], 'cantidad': disp(c)}], 'pagos': [{'monto': c['precio'] * disp(c), 'medio': 'efectivo'}]})
    await ir(page, '/ventas/nueva'); await escanear(page, barras(c['codigo']))
    await page.click('button:has-text("Cobra todo")'); await page.click('button[type=submit]:has-text("Registrar venta")')
    ok(await aviso(page, 'Venta guardada en este equipo'), 'la caja vende sin saber que ya no quedaba (no hay señal)')

    # entrada de mercadería y sus etiquetas
    await ir(page, '/compras/nueva')
    ok('la entrada queda guardada en este equipo' in await page.inner_text('#vista'), 'Nueva entrada avisa que se guarda en el celular')
    for _ in range(3):
        await escanear(page, barras(e['codigo']))
    await page.click('button[type=submit]:has-text("Registrar entrada")')
    ok(await aviso(page, 'Entrada guardada en este equipo'), 'la entrada de mercadería queda guardada')
    await page.wait_for_selector('h1:has-text("Compras")'); await vista(page)
    await page.locator('.pendientes a:has-text("Etiquetas")').click(); await vista(page)
    ok('espera conexión' in await page.inner_text('#vista') and await page.locator('.tarjeta-cab .acciones', has_text=re.compile(r'^3 etiqueta')).count() == 1,
       'las etiquetas de la entrada que espera salen igual: una por unidad (3)')

    # la copia ya tiene en cuenta todo lo que espera
    ajustado = {v['id']: v for v in await page.evaluate("""async () => { const { db } = await import('./js/api.js');
        return db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }); }""")}
    ok(disp(ajustado[a['id']]) == disp(a) - 1 and disp(ajustado[b['id']]) == disp(b) - 1 and disp(ajustado[e['id']]) == disp(e) + 3,
       'el stock que se ve sin internet ya descuenta lo vendido y lo reservado, y suma lo que entró')
    await ir(page, '/caja')
    ok('Sin subir todavía: 3 ventas hechas sin internet' in await page.inner_text('#vista'), 'la caja del día muestra lo cobrado que todavía no se subió')
    await foto(page, 's05_caja_sin_internet', completa=True)
    await page.click('.nav-movil button:has-text("Más")'); await page.click('.hoja-mas a:has-text("Sin internet")'); await vista(page)
    ok(await page.locator('.alerta-fila[data-op]').count() == 5, 'Sin internet lista las 5 cargas que esperan (cliente, 3 ventas y la entrada)')
    ok(await page.locator('.caja-local:has-text("Carapeguá") .chip:has-text("Este equipo")').count() == 1,
       'después de recargar sin internet, el celular sigue figurando como la caja de Carapeguá')
    await foto(page, 's06_esperando', completa=True)

    # el otro celular no puede vender sin internet: no es la caja
    await ir(otro, '/ventas/nueva')
    ok('vende solo la caja (Celular de la caja)' in await otro.inner_text('#vista'), 'en otro celular sin internet, Nueva venta avisa que vende solo la caja')
    await escanear(otro, barras(a['codigo']))
    await otro.click('button:has-text("Cobra todo")'); await otro.click('button[type=submit]:has-text("Registrar venta")')
    ok(await aviso(otro, 'vende solo la caja'), 'y no deja guardar la venta: así no se vende dos veces lo mismo')
    ok(await otro.evaluate(pendientes_js) == 0, 'en ese celular no queda nada para subir')
    await foto(otro, 's07_otro_celular', completa=True)

    # ---- vuelve la señal: se sube solo, en orden, con la hora en que se hizo
    await ctx.set_offline(False)
    ok(await aviso(page, 'Se subió lo cargado sin internet', 30000), 'al volver la señal se sube todo solo')
    await page.wait_for_selector('.banda-red.mal', timeout=15000)
    ok('no se pudo subir' in await page.inner_text('.banda-red'), 'la banda avisa que una carga no se pudo subir')
    filas = consulta(f"""select s.tipo, extract(epoch from s.subida_en - s.hecha_en)::int, s.equipo = '{caja['caja_equipo']}',
        coalesce(v.numero, c.numero)::text, case when v.entregada_en is null then 'reservada' else 'entregada' end,
        (select bool_and(p.cobrado_en = v.creada_en) from pagos p where p.venta_id = v.id),
        (select bool_and(m.creado_en = v.creada_en) from movimientos m where m.venta_id = v.id),
        v.creada_en = s.hecha_en or c.creado_en = s.hecha_en or (s.tipo = 'guardar_cliente' and k.creado_en = s.hecha_en)
      from subidas_sin_internet s left join ventas v on v.id = s.ref left join compras c on c.id = s.ref left join clientes k on k.id = s.ref
      order by s.hecha_en""")
    tipos = [f[0] for f in filas]
    ok(tipos == ['crear_venta', 'guardar_cliente', 'crear_venta', 'registrar_compra'], f'se subieron 4 cargas, en el orden en que se hicieron ({tipos})')
    ok(all(f[2] == 't' for f in filas), 'cada subida queda anotada con el equipo que la hizo')
    ok(all(f[7] == 't' for f in filas) and int(filas[0][1]) >= 5,
       f'cada cosa queda con la hora en que se hizo, no la de la subida (la primera venta, {filas[0][1]} s antes)')
    ok(filas[0][5] == 't' and filas[0][6] == 't' and filas[2][5] == 't', 'los cobros y los movimientos de stock también quedan con esa hora')
    ok(filas[0][4] == 'entregada' and filas[2][4] == 'reservada', 'la venta queda entregada y la reserva, reservada')
    rosa = consulta("select telefono from clientes where nombre = 'Rosa Sin Señal'")
    ok(rosa == [['0982 000 111']], 'el cliente nuevo se subió antes que su reserva, con su teléfono')
    cj = rpc(tok_m, 'caja_dia', {'fecha': hoy_py, 'local_id': 1})
    ok(any(m['venta_numero'] == int(filas[0][3]) for m in cj['movimientos']), 'el cobro hecho sin internet entra en la caja del día')

    # la que no se pudo subir: se ve por qué y se decide
    await page.click('.banda-red a:has-text("Revisar")'); await vista(page)
    fila = page.locator('.alerta-fila[data-op]')
    ok(await fila.count() == 1 and 'stock' in (await fila.inner_text()).lower(), 'en Sin internet se ve cuál falló y por qué (ya no había stock)')
    await foto(page, 's08_no_se_pudo_subir', completa=True)
    await fila.locator('button:has-text("Reintentar")').click()
    ok(await aviso(page, 'Todavía no se puede subir'), 'Reintentar sin corregir el stock vuelve a avisar')
    await fila.locator('button:has-text("Descartar")').click()
    await page.click('.ventana-pie button:has-text("Descartar")')
    ok(await aviso(page, 'Carga descartada'), 'Descartar la borra del celular')
    await page.wait_for_selector('.banda-red', state='hidden', timeout=10000)
    ok(await page.evaluate(pendientes_js) == 0, 'sin nada pendiente, la banda desaparece')
    await ir(page, '/ventas')
    t = await page.locator('#vista').text_content()
    ok(f'V-{int(filas[0][3]):04d}' in t and f'V-{int(filas[2][3]):04d}' in t and await page.locator('.pendientes').count() == 0,
       'en Ventas ya figuran con su número y no queda nada esperando')
    await ctx2.set_offline(False)
    await ctx.close(); await ctx2.close()


if __name__ == '__main__':
    asyncio.run(main())
