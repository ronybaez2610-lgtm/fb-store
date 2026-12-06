# FB STORE PY · Sistema de gestión

App privada para manejar la mercadería del local desde la laptop y los celulares Android.
Los datos viven en Supabase (proyecto `fb-store`) y la app se publica gratis con GitHub Pages.

**Versión 1.3.0 · Etapa de mercadería, con dos locales**

## Qué hace esta versión

- **Ingreso** con usuario y contraseña, cierre de sesión y cambio de contraseña.
- **Usuarios y permisos** por persona: Mercadería, Compras, Ventas, Cobros, Anular y Administrador.
- **Catálogo** con colores, fotos y talles, en cinco categorías:
  - **Botines** y **Championes**.
  - **Ropa**: remeras, camisetas y shorts.
  - **Accesorios**: cinta coban, cinta kinesiológica, rodilleras, canilleras, guantes y coderas.
  - **Termos y guampas**: termos, vasos, guampas y bombillas para guampa.
  - Cada combinación de modelo, color y talle recibe un código único automático (ej. `BOT-0001-01-40`).
  - Los talles de calzado pueden llevar las escalas EUR, BR, UK y US de la etiqueta del fabricante.
  - El calzado se cuenta por par y lo demás por unidad.
  - Lo que viene en una sola medida lleva el talle **Único**. Los termos y vasos pueden usar la capacidad como talle (ej. `1,9 L` o `40 oz`).
- **Entradas de mercadería**:
  - El proveedor es opcional: se elige uno guardado o se agrega al recibir el pedido.
  - Se guardan la fecha, las cantidades y el costo (opcional).
  - Dos compras del mismo artículo pueden tener proveedores distintos.
- **Anulaciones**: cada anulación guarda quién la hizo, cuándo y por qué, y el stock vuelve atrás.
- **Dos locales**: Carapeguá (central) y Paraguarí.
  - Arriba se elige qué local mirar, o "Todos los locales". Cada persona arranca en su local habitual.
  - Cada entrada de mercadería indica el local que la recibe.
  - **Envíos**: la mercadería sale de un local, queda "en camino" y se suma al otro cuando alguien toca **Llegó**. Si no se mandó, se anula con motivo y vuelve al origen.
  - **Pedidos**: un local le pide mercadería al otro (por ejemplo, Carapeguá le pide botines a Paraguarí) desde la ficha del producto con **Pedir a Paraguarí**.
    - Lo pedido queda **apartado** en el local que lo tiene: no se puede vender ni mandar a otro lado.
    - Al otro local le aparece en Inicio. Lo manda con un toque (puede mandar menos si falta algo) o toca **No se puede enviar** y escribe el motivo.
    - Cuando llega, se toca **Llegó**, igual que en cualquier envío.
  - Cada persona arranca en su local habitual, aunque compartan la misma laptop.
- **Inventario por talle**: lo disponible en cada local, lo que está en camino, el total, el mínimo y las alertas de reposición.
- **Ficha de producto** con el historial de movimientos de cada talle.
- **Soporte** (solo el administrador):
  - Registro de errores de todos los equipos, con un botón "Copiar informe".
  - Prueba de fluidez del catálogo y del inventario, como pide el documento de requisitos.
- **Sin internet** la app abre igual y avisa que no hay conexión. Guardar ventas sin conexión llega en una etapa siguiente.

## Puesta en marcha (una sola vez)

### 1. Crear la base de datos

1. Entrá a [supabase.com](https://supabase.com) y abrí el proyecto **fb-store**.
2. En el menú de la izquierda tocá **SQL Editor** → **New query**.
3. Abrí el archivo `sql/001_mercaderia.sql`, copiá todo el contenido, pegalo y tocá **Run**. Tiene que decir **Success. No rows returned**.
4. Abrí una consulta nueva con `sql/002_locales.sql` y tocá **Run**. Tiene que decir **Locales listos**.
5. Abrí otra consulta con `sql/003_categorias.sql` y tocá **Run**. Tiene que decir **Categorías listas: Botines, Championes, Ropa, Accesorios, Termos y guampas**.
6. Abrí otra consulta con `sql/004_pedidos.sql` y tocá **Run**. Tiene que decir **Pedidos listos**.

Los scripts se ejecutan siempre en ese orden. Si alguna vez volvés a correr uno, corré después todos los que le siguen.

Si ya estaban usando la versión 1.0.0, corré el 002, el 003 y el 004: lo que ya cargaron queda en Carapeguá. Lo que esté en Paraguarí pasalo con un envío.

Si ya estaban usando la 1.1.0, corré el 003 y el 004. Si ya estaban con la 1.2.0, corré solo el 004. Ningún código que ya exista cambia.

Si Supabase avisa que la consulta tiene operaciones "destructivas", confirmá con **Run this query**. Esas líneas solo reemplazan versiones anteriores de las vistas y reglas, y no borran datos. El script se puede volver a ejecutar sin perder nada.

### 2. Cerrar el registro público

Así nadie de afuera puede crearse una cuenta.

1. Andá a **Authentication** → **Sign In / Providers**.
2. Desactivá **Allow new users to sign up**.
3. Tocá **Save changes**.

### 3. Crear los usuarios

Creá primero el tuyo: **el primer usuario queda como administrador**.

1. Andá a **Authentication** → **Users** → **Add user** → **Create new user**.
2. En **Email** poné el usuario seguido de `@fbstore.local`, por ejemplo `lolo@fbstore.local`. Para entrar a la app alcanza con escribir `lolo`.
3. Escribí una contraseña de al menos 6 caracteres.
4. Dejá marcado **Auto Confirm User** y tocá **Create user**.
5. Repetí con `tio@fbstore.local` y `mama@fbstore.local`, o con los nombres que prefieras.

Después, en la app, entrá con tu usuario y andá a **Usuarios**:

- Corregí los nombres (por ejemplo "Tío" y "Mamá").
- Elegí el **local habitual** de cada uno (por ejemplo, el tío en Paraguarí).
- Asigná los permisos. Hay dos perfiles sugeridos según el documento:
  - **Encargado de mercadería** (el tío): productos, ventas, cobros y anulaciones.
  - **Pedidos a proveedores** (la mamá): entradas de mercadería, ventas, cobros y anulaciones.
- Cada permiso se puede tildar o destildar por separado.

### 4. Subir la app a GitHub

1. Abrí el repositorio `github.com/ronybaez2610-lgtm/fb-store`.
2. Tocá **Add file** → **Upload files**.
3. Arrastrá **todo el contenido** de esta carpeta: `index.html`, `sw.js`, `manifest.webmanifest`, `README.md`, `.nojekyll` y las carpetas `css`, `js`, `assets` y `sql`.
4. Tocá **Commit changes**.

### 5. Publicarla con GitHub Pages

1. En el repositorio, andá a **Settings** → **Pages**.
2. En **Source** elegí **Deploy from a branch**.
3. En **Branch** elegí `main` y la carpeta `/ (root)`, y tocá **Save**.
4. Esperá uno o dos minutos. La app queda en: **https://ronybaez2610-lgtm.github.io/fb-store/**

### 6. Instalarla en cada equipo

- **Android:** abrí la dirección en Chrome → menú ⋮ → **Instalar app** o **Agregar a la pantalla principal**.
- **Laptop:** en Chrome o Edge tocá el ícono de instalar que aparece a la derecha de la barra de direcciones.

## Antes de cargar la mercadería real

El documento pide comprobar algunas cosas en los equipos del local:

1. La app abre en la laptop y en cada celular, con wifi y con datos móviles.
2. Cada cuenta hace solo lo que le corresponde. Por ejemplo, la mamá no ve "Nuevo producto" y el tío no ve "Usuarios".
3. **Soporte → Prueba de fluidez:** hacela en cada equipo, con el catálogo y con el inventario, cuando ya haya productos con fotos.
   - Objetivo: perder **5 % de cuadros o menos**, sin pausas visibles.
   - El resultado queda guardado con el equipo y la frecuencia de su pantalla.

La prueba de respaldo y restauración con una venta, sus cobros y la foto de la factura se hace cuando estén las ventas.

## Si algo no funciona

| Mensaje | Qué hacer |
|---|---|
| "Usuario o contraseña incorrectos." | Revisá que el usuario esté creado en Supabase con `@fbstore.local` y con **Auto Confirm User**. |
| "Tu usuario está desactivado o no tiene perfil." | Activalo en **Usuarios**. Si lo creaste antes de correr el script, volvé a ejecutar `001_mercaderia.sql`. |
| "No se pudo cargar" con un texto técnico | Volvé a ejecutar `001_mercaderia.sql`, `002_locales.sql`, `003_categorias.sql` y `004_pedidos.sql`, en ese orden. Si sigue, andá a **Soporte**, copiá el informe y pegalo en el chat. |
| No aparece el selector de local arriba | Falta ejecutar `002_locales.sql`. |
| No aparece la categoría Termos y guampas | Falta ejecutar `003_categorias.sql`. |
| No aparece "Pedir a otro local" ni la pestaña Pedidos | Falta ejecutar `004_pedidos.sql`. |
| "Sin conexión" | No hay internet en ese equipo. Cuando vuelva, tocá **Reintentar**. |

Si alguien olvida su contraseña, el administrador la cambia en **Usuarios → Contraseña**. Cada persona puede cambiar la suya desde su menú.

## Seguridad

- La clave **publishable** que está en `js/config.js` es pública a propósito. Lo que protege los datos son las reglas de la base:
  - Solo el personal activo puede leer.
  - Nadie escribe directo en las tablas: todo pasa por funciones que revisan los permisos de cada persona.
- **Nunca** pongas en la app ni compartas la **Secret key** (`sb_secret_…` / `service_role`) ni la contraseña de la base de datos.
- El repositorio es público, pero solo contiene el código. Los productos, compras y fotos quedan en Supabase, detrás del usuario y la contraseña.

## Estructura

```
index.html              Entrada de la app
manifest.webmanifest    Datos para instalarla como app
sw.js                   Guarda la app en el equipo para abrir sin internet
css/app.css             Estilos (azul noche y menta)
js/config.js            Dirección del proyecto de Supabase
js/api.js               Conexión con Supabase (sesión, datos y fotos)
js/ui.js                Piezas de pantalla, formatos (Gs., fechas) y avisos
js/app.js               Menú, permisos y navegación
js/errores.js           Registro de errores para Soporte
js/fluidez.js           Prueba de fluidez
js/views/               Una pantalla por archivo
assets/                 Logo, íconos y letra Inter
sql/001_mercaderia.sql  Base de datos: usuarios, catálogo, stock y compras
sql/002_locales.sql     Base de datos: dos locales, stock por local y envíos
sql/003_categorias.sql  Base de datos: categorías Ropa, Accesorios y Termos y guampas; talle Único
sql/004_pedidos.sql     Base de datos: pedidos entre locales (apartar, mandar o cancelar)
```

## Próximas etapas

1. **Ventas, reservas y cobros:**
   - Reservas con aviso a los 30 días sin seña.
   - Ventas de mostrador y entregas.
   - Señas y cuotas en guaraníes, con saldo pendiente.
   - Cancelaciones con devolución del dinero.
   - Número y foto de la factura del talonario.
2. **Trabajo sin internet:**
   - Guardar en el equipo durante un corte, con caja designada.
   - Sincronizar sin duplicar al volver la conexión.
   - Copia de seguridad y prueba de restauración.

Las ventas, reservas y cobros también van a ser por local: cada venta descuenta del local donde se hace.

Todo lo que se cargue ahora (productos, fotos, proveedores, entradas y envíos) se sigue usando tal cual en las próximas etapas.
