# FB STORE PY · Sistema de gestión

App privada para manejar la mercadería y las ventas del local desde la laptop y los celulares Android.
Los datos viven en Supabase (proyecto `fb-store`) y la app se publica gratis con GitHub Pages.

**Versión 1.6.0 · Mercadería y ventas, con dos locales y trabajo sin internet**

## Qué hace esta versión

- **Ingreso** con usuario y contraseña, cierre de sesión y cambio de contraseña.
- **Usuarios y permisos** por persona: Mercadería, Compras, Ventas, Cobros, Anular, Precios y ganancias, y Administrador.
- **Ventas**, cada una del local donde se hace:
  - **De mostrador**: el cliente se la lleva en el acto. El cobro viene con el total y se puede dividir en varios medios.
  - **Reservas**: quedan apartadas con el nombre del cliente hasta que las retira o se le llevan a domicilio.
  - **Cobros** en guaraníes (seña, cuotas o todo) con fecha, monto, medio y quién cobró: efectivo, transferencia, QR y tarjeta de débito o crédito.
  - Se puede **entregar debiendo**: el saldo queda en la ficha del cliente con su **plan de pago semanal, quincenal o mensual**. Las cuotas atrasadas aparecen en Inicio.
  - Las reservas con **30 días sin seña** aparecen en Inicio para decidir si se mantienen o se libera la mercadería.
  - **Cancelar una reserva** (o anular una venta) devuelve la mercadería al stock. Lo cobrado se conserva y queda **para devolver** hasta que se registra la devolución del dinero.
  - **Cambios de talle y devoluciones** de ventas entregadas. Si es del mismo modelo, vale lo mismo que pagó.
  - **Precio distinto al de lista**: solo con el permiso Precios y ganancias. Queda anotado el precio de lista, el cobrado, el motivo y quién lo puso.
  - **Ganancia** de cada venta, con el costo promedio de las entradas. Solo la ve quien tiene Precios y ganancias.
- **Clientes**: ficha con lo que compró, lo que pagó, lo que debe y su WhatsApp.
- **Caja del día**: lo cobrado y lo devuelto por medio de pago y por persona, con cada movimiento.
- **Catálogo** con colores, fotos y talles, en cinco categorías:
  - **Botines** y **Championes**.
  - **Ropa**: remeras, camisetas y shorts.
  - **Accesorios**: cinta coban, cinta kinesiológica, rodilleras, canilleras, guantes y coderas.
  - **Termos y guampas**: termos, vasos, guampas y bombillas para guampa.
  - Cada combinación de modelo, color y talle recibe un código único automático (ej. `BOT-0001-01-40`).
  - Los talles de calzado pueden llevar las escalas EUR, BR, UK y US de la etiqueta del fabricante.
  - El calzado se cuenta por par y lo demás por unidad.
  - Lo que viene en una sola medida lleva el talle **Único**. Los termos y vasos pueden usar la capacidad como talle (ej. `1,9 L` o `40 oz`).
  - Un talle o un color se quita con el tachito: deja de venderse y de aparecer en las entradas, pero su historial queda. Solo se puede quitar si no tiene stock. Para volver a ponerlo, se toca en **Talles quitados** o se escribe de nuevo (mantiene el mismo código).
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
- **Etiquetas con código de barras** para pegar en cada caja o prenda:
  - Se imprimen desde la ficha del producto (una por cada unidad que hay en el local), desde una entrada de mercadería (una por cada unidad recibida) o desde Inventario → **Etiquetas**.
  - Llevan el modelo, el color, la marca, el talle bien grande, el precio (opcional) y el código.
  - Formatos: rollo de etiquetas de 4 × 2 cm (el que se usa en el local, viene elegido), de 5 × 2,5 cm o de 6 × 4 cm, y hoja A4 de 21 etiquetas (63,5 × 38,1 mm) o de 24 (70 × 37 mm). Si el rollo es angosto y la etiqueta va a lo largo, se marca **Imprimir girada**.
  - El código de barras lleva el modelo, el color y el talle (ej. `00010140` para `BOT-0001-01-40`): sale corto y con barras gruesas, fácil de leer aunque la etiqueta sea chica.
  - En una hoja ya usada en parte se elige en qué etiqueta empezar. Si sale corrida, hay un ajuste fino en milímetros.
  - Al imprimir: márgenes **Ninguno**, escala **100 %** y sin encabezados ni pies de página.
- **Lector de códigos de barras** (USB, de los que escriben como un teclado y terminan con Enter):
  - En cualquier pantalla, escanear una etiqueta abre **Nueva venta** con ese artículo. Si no hay stock en el local, o la persona no vende, abre la ficha del producto.
  - En Nueva venta, Nueva entrada, Envíos, Pedidos y Etiquetas, cada escaneo suma una unidad a la lista.
  - Lo escaneado nunca queda escrito en un campo ni registra la venta por error con el Enter del lector.
  - Los buscadores también encuentran el código escrito sin guiones (`bot00010140`) o el número del código de barras (`00010140`).
- **Inventario por talle**: lo disponible en cada local, lo que está en camino, el total, el mínimo y las alertas de reposición.
- **Ficha de producto** con el historial de movimientos de cada talle.
- **Soporte** (solo el administrador):
  - Registro de errores de todos los equipos, con un botón "Copiar informe".
  - Prueba de fluidez del catálogo y del inventario, como pide el documento de requisitos.
- **Trabajo sin internet** (ver la sección de abajo):
  - Se ven productos, precios y stock con lo guardado la última vez que hubo conexión.
  - La caja de cada local vende, reserva y vende a cuotas, también a clientes nuevos. Las entradas de mercadería se cargan desde cualquier equipo.
  - Al volver la conexión se sube todo solo, en orden, con la hora en que se hizo y sin duplicarse.

## Puesta en marcha (una sola vez)

### 1. Crear la base de datos

1. Entrá a [supabase.com](https://supabase.com) y abrí el proyecto **fb-store**.
2. En el menú de la izquierda tocá **SQL Editor** → **New query**.
3. Abrí el archivo `sql/001_mercaderia.sql`, copiá todo el contenido, pegalo y tocá **Run**. Tiene que decir **Success. No rows returned**.
4. Abrí una consulta nueva con `sql/002_locales.sql` y tocá **Run**. Tiene que decir **Locales listos**.
5. Abrí otra consulta con `sql/003_categorias.sql` y tocá **Run**. Tiene que decir **Categorías listas: Botines, Championes, Ropa, Accesorios, Termos y guampas**.
6. Abrí otra consulta con `sql/004_pedidos.sql` y tocá **Run**. Tiene que decir **Pedidos listos**.
7. Abrí otra consulta con `sql/005_ventas.sql` y tocá **Run**. Tiene que decir **Ventas listas**.
8. Abrí otra consulta con `sql/006_sin_internet.sql` y tocá **Run**. Tiene que decir **Trabajo sin internet listo**.

Los scripts se ejecutan siempre en ese orden. Si alguna vez volvés a correr uno, corré después todos los que le siguen.

Si ya estaban usando la versión 1.0.0, corré del 002 al 006: lo que ya cargaron queda en Carapeguá. Lo que esté en Paraguarí pasalo con un envío.

Si ya estaban usando la 1.1.0, corré del 003 al 006. Con la 1.2.0, del 004 al 006. Con la 1.3, el 005 y el 006. Con la 1.4 o la 1.5, solo el 006. Ningún código que ya exista cambia.

El 005 le da el permiso **Precios y ganancias** a quienes ya podían anular (la mamá y el tío). Revisalo en **Usuarios**.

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
- Asigná los permisos. Hay perfiles sugeridos según el documento:
  - **Encargado de mercadería** (el tío): productos, ventas, cobros, anulaciones, y precios y ganancias.
  - **Pedidos a proveedores** (la mamá): entradas de mercadería, ventas, cobros, anulaciones, y precios y ganancias.
  - **Vendedor o vendedora**: ventas y cobros, al precio de lista.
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

La prueba de respaldo y restauración con una venta y sus cobros se hace en la próxima etapa, junto con las copias de seguridad.

## Trabajo sin internet

**Elegir la caja de cada local (una vez, con internet).** Sin internet, en cada local vende un solo equipo: su caja. Así no se vende dos veces el mismo par desde dos celulares.

1. En el celular o la computadora que cobra en el local, entrá a **Más → Sin internet**.
2. Poné un nombre que se entienda, por ejemplo "Celular de la caja de Carapeguá", y tocá **Usar este equipo** en ese local.
3. Hacé lo mismo en el otro local, con su propio equipo.

Si la caja pasa a otro equipo, se elige desde ese equipo nuevo. El anterior deja de vender sin internet en cuanto se entera (al abrir la app con conexión). Con internet vende cualquiera, como siempre.

**Mientras no hay conexión:**
- Arriba aparece una banda amarilla que dice de cuándo son los datos que se ven.
- Se pueden ver productos, precios y stock, también las fichas que no se abrieron antes, y las fotos que ya se vieron.
- La caja puede vender, reservar y vender a cuotas, con un cliente de la lista o uno nuevo. Las entradas de mercadería se cargan desde cualquier equipo, con sus etiquetas.
- El stock que se ve ya descuenta lo vendido y suma lo que entró. En **Ventas**, **Compras** y **Caja del día** aparece lo que espera para subirse.
- Necesitan internet: cobrar cuotas, entregar reservas, cancelar, anular, envíos, pedidos y cargar o editar productos.

**Cuando vuelve la conexión** todo se sube solo, en el orden en que se hizo, y recibe su número. Cada venta, cobro y movimiento de stock queda con la hora en que se hizo, así cae en la caja del día que corresponde. Nada se duplica, aunque la conexión se corte a mitad de camino.

Si algo no se pudo subir, la banda se pone roja. En **Sin internet** se ve qué fue y por qué, con dos botones:
- **Reintentar**, después de corregir, por ejemplo el stock.
- **Descartar**, si ya se resolvió de otra forma.

Lo que cargó una persona se sube cuando ella vuelve a entrar en ese equipo. Por eso, al cerrar sesión con algo pendiente, la app avisa antes.

## Si algo no funciona

| Mensaje | Qué hacer |
|---|---|
| "Usuario o contraseña incorrectos." | Revisá que el usuario esté creado en Supabase con `@fbstore.local` y con **Auto Confirm User**. |
| "Tu usuario está desactivado o no tiene perfil." | Activalo en **Usuarios**. Si lo creaste antes de correr el script, volvé a ejecutar `001_mercaderia.sql`. |
| "No se pudo cargar" con un texto técnico | Volvé a ejecutar los scripts de `sql`, del 001 al 006, en ese orden. Si sigue, andá a **Soporte**, copiá el informe y pegalo en el chat. |
| "Falta actualizar la base de datos" | Falta correr algún script de la carpeta `sql`. Corré los que falten, en orden. |
| No aparece el selector de local arriba | Falta ejecutar `002_locales.sql`. |
| No aparece la categoría Termos y guampas | Falta ejecutar `003_categorias.sql`. |
| No aparece "Pedir a otro local" ni la pestaña Pedidos | Falta ejecutar `004_pedidos.sql`. |
| Ventas dice "Falta un paso" | Falta ejecutar `005_ventas.sql`. |
| Un script dice "ya está aplicado" (o "cannot drop columns from view") | Ese script ya estaba corrido y no cambió nada. Seguí con el siguiente que falte. |
| "Sin conexión" | No hay internet y esa pantalla no se abrió antes en ese equipo. Cuando vuelva la conexión, tocá **Reintentar**. |
| "Sin internet no se puede vender en … todavía no se eligió su caja" | Con internet, en ese equipo entrá a **Más → Sin internet** y tocá **Usar este equipo** en ese local. |
| "Sin internet, en … vende solo la caja" | Vendé desde el equipo que es la caja, o esperá a que vuelva la conexión. |
| "Sin internet todavía no se puede guardar" | Falta ejecutar `006_sin_internet.sql`. |
| Banda roja: "no se pudo subir" | Entrá a **Sin internet**. Ahí dice qué carga fue y por qué. Corregí y tocá **Reintentar**, o **Descartar** si ya se resolvió de otra forma. |
| El lector no hace nada al escanear | Probalo en el Bloc de notas: tiene que escribir el número del código (ej. `00010140`) y bajar de renglón. Si no baja de renglón, configurá el lector para que termine con Enter (viene en el manual, con un código para escanear). |
| "El código … no es de una etiqueta" | Se escaneó el código del fabricante. Escaneá la etiqueta impresa desde la app. |
| La etiqueta sale cortada, chica o corrida | En la ventana de impresión: márgenes **Ninguno**, escala **100 %** y el tamaño de papel de la etiqueta. En hojas A4 queda el **Ajuste fino**. |
| En el rollo, cada etiqueta sale un poco más corrida que la anterior | La impresora tiene que estar en modo etiquetas, calibrada para que detecte el espacio entre una y otra (se hace desde su programa o con el botón, según el modelo). |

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
sw.js                   Guarda la app y las fotos vistas en el equipo, para abrir sin internet
css/app.css             Estilos (azul noche y menta)
js/config.js            Dirección del proyecto de Supabase
js/api.js               Conexión con Supabase (sesión, datos y fotos)
js/sinred.js            Trabajo sin internet: copia de los datos, cola de lo cargado y subida
js/ui.js                Piezas de pantalla, formatos (Gs., fechas) y avisos
js/app.js               Menú, permisos y navegación
js/ventas_comun.js      Piezas de ventas: cobros, plan de pago y clientes
js/codigos.js           Códigos de los artículos y lector de códigos de barras
js/code128.js           Dibuja el código de barras (Code 128) de las etiquetas
js/errores.js           Registro de errores para Soporte
js/fluidez.js           Prueba de fluidez
js/views/               Una pantalla por archivo
assets/                 Logo, íconos y letra Inter
sql/001_mercaderia.sql  Base de datos: usuarios, catálogo, stock y compras
sql/002_locales.sql     Base de datos: dos locales, stock por local y envíos
sql/003_categorias.sql  Base de datos: categorías Ropa, Accesorios y Termos y guampas; talle Único
sql/004_pedidos.sql     Base de datos: pedidos entre locales (apartar, mandar o cancelar)
sql/005_ventas.sql      Base de datos: ventas, reservas, cobros, clientes, cambios y caja
sql/006_sin_internet.sql Base de datos: subir lo cargado sin internet y caja de cada local
```

## Próximas etapas

1. **Copias de seguridad:** copia periódica de los datos y prueba de restauración con una venta y sus cobros.
2. **Mejoras** que vayan pidiendo con el uso.

Todo lo que se cargue ahora (productos, fotos, proveedores, entradas, envíos, ventas y cobros) se sigue usando tal cual en las próximas etapas.
