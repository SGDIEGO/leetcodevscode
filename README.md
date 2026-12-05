# LeetCode Workbench

Extensión de VS Code para resolver problemas de LeetCode sin salir del editor: enunciado,
plantilla, pruebas locales con `g++` y envío al juez real.

> No está afiliada a LeetCode.

## Capturas

La lista de problemas con sus filtros, la plantilla oficial y el enunciado en el mismo panel:

![Lista de problemas, solución y enunciado](https://raw.githubusercontent.com/SGDIEGO/leetcodevscode/main/media/screenshots/problems.png)

El runner local compila con `g++` y compara cada ejemplo, sin enviar nada a LeetCode:

![Resultado del runner local](https://raw.githubusercontent.com/SGDIEGO/leetcodevscode/main/media/screenshots/local-run.png)

## Estado

MVP funcional. Lo que ya funciona:

- Lista de problemas paginada, búsqueda con filtros por dificultad y temas, y reto diario.
- Enunciado en un panel con pistas y etiquetas.
- Generación del archivo `solution.cpp` a partir de la plantilla oficial.
- **Runner local** en C++: compila, ejecuta los ejemplos y compara resultados.
- **Casos de prueba propios** en `tests.json`, con salida esperada opcional.
- **Diagramas de draw.io** en una pestaña junto al enunciado, guardados en `diagram.drawio`.
- **Pegar capturas** del portapapeles directamente en el diagrama con un botón o `Ctrl+Shift+V`.
- Integración con el panel **Testing** de VS Code (un test por ejemplo y por caso propio).
- **Depuración local** con gdb sobre el ejemplo o test que elijas.
- **Ejecutar** y **Enviar** contra el juez de LeetCode.
- Caché en disco de los enunciados ya visitados.

## Requisitos

- VS Code 1.85 o superior.
- Un compilador de C++ con soporte de `bits/stdc++.h`. En Windows, MSYS2:

  ```powershell
  winget install MSYS2.MSYS2
  C:\msys64\usr\bin\bash.exe -lc "pacman -S --noconfirm mingw-w64-ucrt-x86_64-gcc"
  ```

  La extensión lo detecta en `C:\msys64\ucrt64\bin\g++.exe`. Si lo tienes en otro sitio,
  configura `leetcode.cpp.compiler`.

## Conectar la cuenta

**No hay que copiar ninguna cookie.** Ejecuta **LeetCode: Iniciar sesión**: se abre una ventana
de **Google Chrome** (o Edge si no tienes Chrome) con un perfil dedicado y la extensión salta
directa al botón **Continuar con Google**. Eliges tu cuenta y la extensión detecta la sesión sola
y cierra la ventana.

Por debajo: el navegador se lanza con `--remote-debugging-port=0` y un `--user-data-dir` propio;
la extensión lee el puerto de `DevToolsActivePort`, se conecta por CDP y consulta
`Storage.getCookies`. El salto a Google también usa CDP: busca el enlace en el DOM en vez de
hardcodear la URL, así que si LeetCode lo cambia seguimos funcionando mientras exista el botón.
El perfil persiste, así que cuando la sesión caduca el mismo comando la renueva sin escribir nada.

Ajustes relacionados:

| Ajuste | Por defecto | Qué hace |
|---|---|---|
| `leetcode.auth.browser` | `auto` | `auto` usa Chrome y cae a Edge; también acepta `chrome`, `edge` o una ruta a un ejecutable Chromium |
| `leetcode.auth.googleSignIn` | `true` | Ir directo al acceso con Google; si el botón no aparece, deja la página de login normal |

Por qué no hay un botón "Sign in with Google" embebido: LeetCode no expone OAuth a terceros —no
existe `client_id` ni `redirect_uri`— y Google bloquea OAuth dentro de webviews embebidos. La
única forma de que el login ocurra "con Google" es que ocurra en un navegador real, que es lo
que hace este flujo.

### Si Google dice "este navegador o la app no es seguro"

Chrome marca `navigator.webdriver = true` en cuanto se lanza con el depurador remoto, y la
extensión lo necesita para leer la cookie de sesión. Por eso la ventana se abre con
`--disable-blink-features=AutomationControlled`, que quita solo esa marca: el login lo sigues
haciendo tú, a mano. Si aun así aparece el aviso, en esa misma ventana puedes entrar con
correo/contraseña o con GitHub, o usar **LeetCode: Iniciar sesión (método manual)**.

Si no tienes Chrome ni Edge, o prefieres el método clásico, existe
**LeetCode: Iniciar sesión (método manual)**, que acepta el valor de `LEETCODE_SESSION`.

El token se guarda en `SecretStorage` (cifrado por el sistema operativo), nunca en
`settings.json` ni en el repositorio. **LeetCode: Cerrar sesión** borra el token y el perfil del
navegador.

## Uso

| Acción | Cómo |
|---|---|
| Abrir un problema | Icono de LeetCode en la barra lateral, o `Ctrl+Shift+P` → *LeetCode: Buscar problema* |
| Probar local | `Ctrl+Shift+P` → *LeetCode: Probar localmente*, o el panel Testing |
| Depurar local | Botón del bicho en el enunciado, o `Ctrl+Shift+P` → *LeetCode: Depurar localmente* |
| Ejecutar en LeetCode | Botón ▶ en la barra del editor |
| Enviar | Botón de nube en la barra del editor |

Las soluciones se guardan en `leetcode/<id>-<slug>/solution.cpp` dentro del workspace. El `<id>` es
el número que muestra LeetCode, que no siempre coincide con su ID interno (por ejemplo, *Ugly
Number III* es 1201 en la web y 1307 internamente). El envío usa el interno por debajo. Las
carpetas creadas antes con el ID interno se renombran solas la primera vez que abres el problema.

### Filtros

El árbol y el buscador comparten los mismos filtros: dificultad y temas.

- En el árbol, pasa el ratón por **Buscar problema...**: el engranaje a la derecha abre el
  submenú de filtros (dificultad, temas y limpiar). Con filtros activos, el estado aparece en esa
  misma fila (`Media · 2 temas`).
- En el buscador (`LeetCode: Buscar problema`) los filtros son los iconos al final de la línea:
  dificultad, temas y limpiar (este último solo aparece si hay filtros). Al elegir uno, la lista
  se recarga sin cerrar el buscador y el estado queda en el título.
- Varios temas se combinan con **AND**: el problema debe tener todos los temas elegidos.
- En el selector de temas puedes **marcar con el checkbox** para elegir varios, o **escribir un tema
  y pulsar Enter**: se aplica el tema resaltado. (Enter sin nada marcado también funciona así.)
- Los filtros se guardan por workspace: al reiniciar VS Code siguen aplicados.
- El catálogo incluye 173 temas. Se excluyen `Database` y `Shell` porque LeetCode no ofrece C++
  para ellos; `Concurrency` sí se incluye.

### Qué hace cada botón

El enunciado se abre al lado de la solución y los botones actúan sobre **ese** problema, aunque
tengas otra solución abierta. En la barra del enunciado son iconos: pasa el ratón por encima para
ver qué hace cada uno.

| Icono | Acción | Qué hace |
|---|---|---|
| Documento | Abrir archivo | Abre la solución de ese problema en el editor |
| Terminal | Probar local | Compila con `g++` y ejecuta los ejemplos y tus tests. No llama a LeetCode |
| Bicho | Depurar local | Compila sin optimizar y abre el depurador en el caso que elijas. Necesita `gdb` y la extensión C/C++ de Microsoft |
| Más (`+`) | Añadir caso de prueba | Crea un test propio en `tests.json` con un asistente |
| ▶ en círculo | Ejecutar en LeetCode | Corre contra el juez con los ejemplos. No cuenta como envío |
| Avión de papel | Enviar | Envía la solución y devuelve el veredicto definitivo |

Los comandos de la barra del editor también aceptan el archivo de solución (`solution.cpp`) y
resuelven el problema por la ruta, por el editor activo o por el último problema abierto.

Junto a los iconos hay dos pestañas: **Enunciado** y **Diagrama**. La segunda abre draw.io
dentro del propio panel para que anotes el problema sin salir de VS Code.

### Depurar

El bicho compila una variante sin optimizar (`-O0 -g3`) y abre el depurador de la extensión
C/C++ de Microsoft sobre el caso que elijas. Es un binario distinto del runner normal, así
que la caché de *Probar local* no se toca.

1. Pon un breakpoint en `solution.cpp` (en una línea con código).
2. Pulsa el bicho del enunciado o `Ctrl+Shift+P` → *LeetCode: Depurar localmente*.
3. Elige el ejemplo, uno de tus tests, o **Todos los casos**. La sesión arranca sola.

Necesita `gdb`. En MSYS2 (UCRT64):

```powershell
pacman -S mingw-w64-ucrt-x86_64-gdb
```

Si está en otra ruta, define `leetcode.cpp.debugger`. Si falta la extensión C/C++, VS Code
ofrece instalarla la primera vez. Al cerrar la sesión, la salida de cada caso aparece en el
panel **LeetCode**.

La depuración es siempre local: los breakpoints van sobre tus casos, no sobre el juez remoto.

### Casos de prueba propios

Además de los ejemplos oficiales puedes añadir tus propios casos, sin límite y sin enviarlos al
juez. Se guardan en un `tests.json` junto a `solution.cpp`, dentro de la carpeta del problema:

```json
[
  { "input": ["()"], "expected": true },
  { "input": ["([)]"], "expected": false },
  { "input": ["(((("] }
]
```

- `input` son los argumentos en el mismo orden que la firma, escritos como en LeetCode
  (`"()"`, `[1,2,3]`, `null`…).
- `expected` es opcional. Si lo omites, el caso se ejecuta y se muestra el resultado obtenido,
  pero no se marca como fallo.
- También vale la forma corta (`["()"]`) si no quieres comprobar la salida.

Para crearlos:

- Botón **+** del enunciado, o `Ctrl+Shift+P` → *LeetCode: Añadir caso de prueba*. El asistente
  pide un valor por parámetro con el nombre y tipo reales, valida el JSON y luego la salida
  esperada.
- *LeetCode: Editar casos de prueba* abre `tests.json` para pegar varios de golpe.
- *LeetCode: Quitar caso de prueba* muestra una lista con vista previa.

Los tests propios aparecen como `Test 1`, `Test 2`… en **Probar local**, en el panel **Testing**
y en el selector de *Depurar*. No se envían a LeetCode: *Ejecutar en LeetCode* y *Enviar* siguen
usando solo los ejemplos oficiales.

### Diagramas con draw.io

La pestaña **Diagrama** del enunciado incrusta el editor oficial de draw.io. Sirve para anotar
el problema: dibujar el árbol, trazar el flujo, marcar casos límite o añadir texto y formas.

- El diagrama se carga solo al abrir su pestaña: el enunciado aparece al instante y, si
  draw.io no responde, el resto del panel sigue funcionando.
- El diagrama se guarda en `diagram.drawio`, junto a `solution.cpp`, y se actualiza solo
  mientras dibujas.
- Puedes exportar a PNG o SVG desde el menú de draw.io; el archivo aparece al lado de la
  solución.
- El botón de imagen (esquina superior derecha) o `Ctrl+Shift+V` pega la captura que tengas en
  el portapapeles. Se inserta en el centro de la página y queda incrustada dentro de
  `diagram.drawio`, sin archivos extra. `Ctrl+V` sigue pegando texto y formas dentro de draw.io.
- La lectura del portapapeles usa PowerShell en Windows. En macOS o Linux, inserta la imagen
  con *Arrange → Insert → Image*.
- El editor se carga desde `embed.diagrams.net`, así que necesita conexión. El archivo es
  local y no se envía a LeetCode.
- Si `diagram.drawio` existe pero no es un XML de draw.io válido, la pestaña muestra el error
  y no lo sobrescribe.

El archivo es XML estándar de draw.io: puedes abrirlo luego en <https://app.diagrams.net> o en
cualquier editor de draw.io.

### IntelliSense: clangd y cpptools

La plantilla de LeetCode no lleva `#include` ni `using namespace std;` porque su editor los
inyecta. Fuera de la web, clangd y cpptools marcan `string`, `vector`, etc. como errores. La
combinación recomendada es **clangd como servidor de lenguaje y cpptools solo como depurador**:

1. Desactiva el IntelliSense de cpptools para no duplicar diagnósticos y dile a clangd que
   consulte el compilador de MSYS2 (`settings.json`):

   ```json
   "C_Cpp.intelliSenseEngine": "disabled",
   "clangd.arguments": ["--query-driver=C:/msys64/ucrt64/bin/*"]
   ```

2. Crea `%LocalAppData%\clangd\config.yaml` para que clangd use ese compilador y anticipe los
   includes de LeetCode solo dentro de la carpeta de soluciones:

   ```yaml
   If:
     PathMatch: '.*/leetcode/.*\.(cpp|cc|h|hpp)'
   CompileFlags:
     Compiler: "C:/msys64/ucrt64/bin/g++.exe"
     Add: [-std=gnu++20, -include, "C:/Users/TU_USUARIO/AppData/Local/clangd/leetcode-prelude.h"]
   ```

3. Crea `%LocalAppData%\clangd\leetcode-prelude.h` con lo que LeetCode da por hecho:

   ```cpp
   #pragma once
   #include <bits/stdc++.h>
   using namespace std;
   ```

Con esto, un archivo que solo contiene `class Solution` queda sin subrayados, y los proyectos
fuera de una carpeta `leetcode/` siguen con el análisis estricto de clangd. Si cambias
`leetcode.workspace.folder`, ajusta el patrón `PathMatch`.

## Cómo funciona el runner local

El archivo que editas es exactamente la plantilla de LeetCode: solo la clase `Solution`, sin
`main`. Al ejecutar, la extensión genera en un directorio temporal:

1. Un `main.cpp` **tipado**, construido a partir de `metaData` (nombre, parámetros y retorno).
2. Los casos de ejemplo en JSON.
3. Una copia de `lc_harness/lc_harness.hpp`, un runtime mínimo con parser JSON, constructores de
   `ListNode`/`TreeNode` y serialización.

Compila una vez, guarda el binario en caché por hash del código y ejecuta. Los resultados se
escriben a un archivo con `flush` por caso, así que un segfault no borra lo ya calculado.

### Por qué el resultado local es aproximado

La comparación es por valor serializado, con tolerancia para `double`. Los problemas con juez
especial (respuesta única pero no determinista, `void` con modificación in-place en un parámetro
que no es el primero, etc.) pueden dar falsos negativos. **Solo "Enviar" da el veredicto real.**

## Limitaciones conocidas

- Solo C++ y solo `leetcode.com`.
- Los tests ocultos no se pueden ejecutar localmente: LeetCode no los expone.
- Los problemas de diseño (`LRUCache` y similares) no tienen runner local todavía; sí se pueden
  enviar.
- La depuración local necesita `gdb` y la extensión C/C++ de Microsoft.
- Pegar imágenes del portapapeles en el diagrama requiere Windows; en otros sistemas hay que
  insertarlas desde el menú de draw.io.
- Automatizar envíos va contra los términos de LeetCode. Úsalo con tu propia cuenta y sin
  automatizar envíos masivos.

## Desarrollo

```powershell
npm install
npm run build      # esbuild -> dist/extension.js
npm run typecheck
npm run test       # árbol de problemas con vscode/API simulados
npm run watch
```

Pulsa `F5` para abrir una ventana de VS Code con la extensión cargada.

### Verificar el harness sin VS Code

```powershell
npx tsc
node scripts/check-harness.mjs   # casos sinteticos: array, arbol, lista, void, string
node scripts/e2e-local.mjs       # problemas reales traidos de la API en vivo
```

El segundo es el que vale: descarga seis problemas reales, genera el harness, compila,
ejecuta y compara. Si pasa, el pipeline local funciona con el formato actual de LeetCode.

### Verificar la API de LeetCode

```powershell
npm run check:api
```

Valida sin sesión las cinco queries (listado, filtros por dificultad y temas, enunciado,
`userStatus`, reto diario) y reconstruye el catálogo de temas. Si esto falla por Cloudflare,
el resto de la extensión tampoco funcionará.

El catálogo empaquetado se regenera con:

```powershell
npm run gen:tags
```

## Estructura

```
src/
  api/        cliente GraphQL, auth, juez remoto
  cache/      almacenamiento JSON en globalStorage
  editor/     generación de archivos y rutas
  problems/   árbol lateral
  runner/     TestController, runner local, generador de harness
  webview/    enunciado y resultados
lc_harness/   runtime de C++ que se copia en cada compilación
```

## Publicar

### Una sola vez: cuenta y publisher

1. Entra en <https://marketplace.visualstudio.com/manage> con una cuenta Microsoft (sirve la
   misma de GitHub si la vinculas).
2. **Create publisher** con el ID `diegodev`, que es el que ya usa `package.json`. Si el ID está
   ocupado, cambia `publisher` por el tuyo.
3. Abre <https://dev.azure.com> → *User settings* → **Personal access tokens** → **New token**:
   *Organization* `All accessible organizations`, *Scopes* `Marketplace` → `Manage`.
   Copia el token (solo se muestra una vez).

### Token y publicación

```powershell
cd C:\Users\diego\projects\leetcodevscode
npx --yes @vscode/vsce@latest login diegodev   # pega el token del paso anterior
npx --yes @vscode/vsce@latest publish
```

`publish` ejecuta `vscode:prepublish` (compila `dist/`), empaqueta y sube la versión de
`package.json`. La ficha tarda unos minutos en aparecer en el Marketplace.

Para siguientes versiones:

```powershell
npx --yes @vscode/vsce@latest publish patch   # 0.6.0 -> 0.6.1 (también minor / major)
```

### Comprobar antes de subir

```powershell
npx --yes @vscode/vsce@latest ls        # qué archivos entran en el .vsix
npx --yes @vscode/vsce@latest package   # genera el .vsix sin publicar
code --install-extension leetcode-workbench-0.6.0.vsix --force
```

## Privacidad

La extensión no recoge telemetría ni envía nada a servidores propios. Solo habla con
`leetcode.com` con la sesión del usuario, que se guarda cifrada por VS Code en `secrets` y se
mantiene en el perfil de Chrome dedicado del equipo. No se comparten cookies ni datos con
terceros.

La pestaña **Diagrama** es opcional: al abrirla se carga el editor de draw.io desde
`embed.diagrams.net`. El diagrama se queda en tu equipo (`diagram.drawio`) y no se sube a
LeetCode ni a ningún servidor propio; draw.io solo recibe la petición de la página del editor.

## Licencia

MIT. Ver [LICENSE](LICENSE).
