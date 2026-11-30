# LeetCode Workbench

Extensión de VS Code para resolver problemas de LeetCode sin salir del editor: enunciado,
plantilla, pruebas locales con `g++` y envío al juez real.

> No está afiliada a LeetCode.

## Estado

MVP funcional. Lo que ya funciona:

- Lista de problemas paginada, búsqueda y reto diario.
- Enunciado en un panel con pistas y etiquetas.
- Generación del archivo `solution.cpp` a partir de la plantilla oficial.
- **Runner local** en C++: compila, ejecuta los ejemplos y compara resultados.
- Integración con el panel **Testing** de VS Code (un test por ejemplo).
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
de Chrome o Edge con un perfil dedicado, inicias sesión ahí (con **Google**, GitHub o email) y
la extensión detecta la sesión sola y cierra la ventana.

Por debajo: el navegador se lanza con `--remote-debugging-port=0` y un `--user-data-dir` propio;
la extensión lee el puerto de `DevToolsActivePort`, se conecta por CDP y consulta
`Storage.getCookies`. El perfil persiste, así que cuando la sesión caduca el mismo comando la
renueva sin escribir nada.

Por qué no hay un botón "Sign in with Google" directo: LeetCode no expone OAuth a terceros —no
existe `client_id` ni `redirect_uri`— y Google bloquea OAuth dentro de webviews embebidos. La
única forma de que el login ocurra "con Google" es que ocurra en un navegador real, que es lo
que hace este flujo.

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
| Ejecutar en LeetCode | Botón ▶ en la barra del editor |
| Enviar | Botón de nube en la barra del editor |

Las soluciones se guardan en `leetcode/<id>-<slug>/solution.cpp` dentro del workspace.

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
- Automatizar envíos va contra los términos de LeetCode. Úsalo con tu propia cuenta y sin
  automatizar envíos masivos.

## Desarrollo

```powershell
npm install
npm run build      # esbuild -> dist/extension.js
npm run typecheck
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
$env:LEETCODE_SESSION="..."
node scripts/spike.mjs
```

Recorre sesión, GraphQL, enunciado, ejecución remota y polling. Si esto falla por Cloudflare,
el resto de la extensión tampoco funcionará.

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

1. Crea el publisher `diegodev` en el Marketplace (o cambia `publisher` en `package.json`).
2. `npx @vscode/vsce package`
3. `npx @vscode/vsce publish -p <token>`

## Licencia

MIT. Ver [LICENSE](LICENSE).
