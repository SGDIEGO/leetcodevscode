import * as vscode from 'vscode';
import type { Question } from '../api/types';
import {
  diagramUri,
  readDiagram,
  writeDiagram,
  writeDiagramExport,
} from '../editor/diagram';
import { readClipboardImage } from '../editor/clipboard-image';
import { insertDiagramImage } from '../editor/diagram-image';

function nonce(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** El HTML viene de LeetCode, pero no ejecutamos nada suyo. */
function sanitize(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

/** JSON seguro dentro de un <script>: evita que un "</script>" cierre la etiqueta. */
function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function badge(difficulty: string): string {
  const cls = difficulty.toLowerCase();
  return `<span class="badge ${cls}">${difficulty}</span>`;
}

type Action = 'open' | 'local' | 'debug' | 'addtest' | 'run' | 'submit';

/** Iconos de linea (24x24) dibujados con el color del tema. */
const ICONS: Record<Action, string> = {
  open: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>',
  local: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  debug: '<path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
  addtest: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  run: '<circle cx="12" cy="12" r="9"/><polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/>',
  submit: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
};

/** Boton solo-icono: el texto del tooltip aparece al pasar el raton. */
function actionButton(action: Action, label: string, tip: string): string {
  return `<button class="icon" data-action="${action}" aria-label="${label}" data-tip="${tip}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[action]}</svg></button>`;
}

function render(question: Question): string {
  const n = nonce();
  const hints = question.hints.length
    ? `<section class="hints"><h3>Pistas</h3>${question.hints
        .map((hint) => `<details><summary>Mostrar pista</summary><div>${sanitize(hint)}</div></details>`)
        .join('')}</section>`
    : '';

  const tags = question.topicTags
    .map((tag) => `<span class="tag">${tag.name}</span>`)
    .join('');

  const paid = question.isPaidOnly
    ? `<p class="warning">Este problema es de pago: el enunciado puede estar incompleto.</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'nonce-${n}' 'unsafe-inline'; script-src 'nonce-${n}'; font-src https: data:; frame-src https://embed.diagrams.net;">
<style nonce="${n}">
  html, body { height: 100%; }
  body { margin: 0; display: flex; flex-direction: column; font-family: var(--vscode-font-family);
         color: var(--vscode-foreground); line-height: 1.6; }
  .toolbar { flex: none; display: flex; gap: 10px; align-items: center; padding: 10px 20px;
             background: var(--vscode-editor-background); border-bottom: 1px solid var(--vscode-panel-border); z-index: 2; }
  .toolbar h1 { font-size: 1.05rem; margin: 0 auto 0 0; font-weight: 600; min-width: 0;
                overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; gap: 2px; align-items: center; flex: none; }
  button.icon { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
                padding: 0; border: none; border-radius: 5px; background: transparent; color: var(--vscode-foreground); cursor: pointer; }
  button.icon svg { width: 17px; height: 17px; }
  button.icon:hover { background: var(--vscode-toolbar-hoverBackground, rgba(90,93,94,.31)); }
  button.icon:active { background: var(--vscode-toolbar-activeBackground, rgba(99,102,103,.4)); }
  button.icon:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  button.icon::after { content: attr(data-tip); position: absolute; top: calc(100% + 8px); right: 0; z-index: 10;
                       width: max-content; max-width: 320px; white-space: normal; text-align: left;
                       padding: 5px 9px; border-radius: 4px; font-size: 0.75rem; line-height: 1.45;
                       background: var(--vscode-editorHoverWidget-background); color: var(--vscode-editorHoverWidget-foreground);
                       border: 1px solid var(--vscode-editorHoverWidget-border, var(--vscode-panel-border));
                       opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .08s ease; }
  button.icon:hover::after, button.icon:focus-visible::after { opacity: 1; visibility: visible; }
  .tabs { flex: none; display: flex; gap: 2px; padding: 0 16px; background: var(--vscode-editor-background);
          border-bottom: 1px solid var(--vscode-panel-border); }
  .tab { border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--vscode-foreground);
         font: inherit; font-size: 0.85rem; padding: 8px 12px; cursor: pointer; opacity: .75; }
  .tab:hover { opacity: 1; }
  .tab.active { opacity: 1; border-bottom-color: var(--vscode-focusBorder); font-weight: 600; }
  .tab:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  #statement-view { flex: 1; overflow: auto; padding-bottom: 4rem; }
  #diagram-view { flex: 1; position: relative; min-height: 0; }
  #diagram-host { position: absolute; inset: 0; }
  #diagram-host iframe { display: block; width: 100%; height: 100%; border: 0; background: var(--vscode-editor-background); }
  .diagram-status { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
                    justify-content: center; gap: 12px; padding: 24px; text-align: center;
                    background: var(--vscode-editor-background); }
  .diagram-status[hidden] { display: none; }
  .diagram-status p { margin: 0; max-width: 460px; }
  .diagram-status button { border: 1px solid var(--vscode-button-border, transparent);
                           background: var(--vscode-button-background); color: var(--vscode-button-foreground);
                           padding: 5px 12px; border-radius: 3px; cursor: pointer; font: inherit; }
  .diagram-status button:hover { background: var(--vscode-button-hoverBackground); }
  .diagram-status button[hidden] { display: none; }
  .diagram-tools { position: absolute; top: 56px; right: 12px; z-index: 3; display: flex; gap: 6px; }
  .diagram-tools[hidden] { display: none; }
  .diagram-tools button.icon { background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
                               border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border)); }
  .diagram-tools button.icon:disabled { opacity: .5; cursor: default; }
  .diagram-tools button.icon:disabled::after { content: none; }
  .diagram-toast { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 4;
                   max-width: min(560px, calc(100% - 32px)); padding: 7px 14px; border-radius: 6px;
                   font-size: 0.8rem; line-height: 1.45;
                   background: var(--vscode-notifications-background, var(--vscode-editorWidget-background));
                   color: var(--vscode-notifications-foreground, var(--vscode-foreground));
                   border: 1px solid var(--vscode-notifications-border, var(--vscode-panel-border));
                   box-shadow: 0 2px 8px rgba(0,0,0,.25); }
  .diagram-toast[hidden] { display: none; }
  .diagram-toast.error { border-color: var(--vscode-inputValidation-errorBorder, #f85149); }
  .badge { font-size: 0.72rem; padding: 2px 8px; border-radius: 10px; text-transform: uppercase; letter-spacing: .04em; }
  .badge.easy { background: rgba(46,160,67,.18); color: #3fb950; }
  .badge.medium { background: rgba(210,153,34,.18); color: #d29922; }
  .badge.hard { background: rgba(248,81,73,.18); color: #f85149; }
  .content { padding: 4px 24px; max-width: 900px; }
  .content pre { background: var(--vscode-textCodeBlock-background); padding: 12px; border-radius: 6px; overflow-x: auto; }
  .content code { font-family: var(--vscode-editor-font-family); font-size: 0.9em; }
  .content img { max-width: 100%; }
  .content table { border-collapse: collapse; }
  .content td, .content th { border: 1px solid var(--vscode-panel-border); padding: 4px 10px; }
  .tag { display: inline-block; font-size: 0.75rem; padding: 2px 8px; margin: 0 6px 6px 0; border-radius: 10px;
         background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
  .meta { padding: 8px 24px 0; }
  .hints { padding: 0 24px; max-width: 900px; }
  details { margin-bottom: 8px; }
  summary { cursor: pointer; color: var(--vscode-textLink-foreground); }
  .warning { margin: 0 24px 12px; color: var(--vscode-editorWarning-foreground); }
</style>
</head>
<body>
  <div class="toolbar">
    <h1>${question.questionFrontendId}. ${question.title}</h1>
    ${badge(question.difficulty)}
    <div class="actions">
      ${actionButton('open', 'Abrir archivo', 'Abrir archivo: abre la solución de este problema en el editor')}
      ${actionButton('local', 'Probar local', 'Probar local: compila con g++ y ejecuta los ejemplos en tu equipo, sin enviar nada')}
      ${actionButton('debug', 'Depurar local', 'Depurar: compila sin optimizar y abre el depurador en el ejemplo que elijas (solo local)')}
      ${actionButton('addtest', 'Añadir caso de prueba', 'Añadir test: crea un caso propio para probar y depurar en local')}
      ${actionButton('run', 'Ejecutar en LeetCode', 'Ejecutar en LeetCode: corre los ejemplos contra el juez, no cuenta como envío')}
      ${actionButton('submit', 'Enviar', 'Enviar: envía la solución y obtiene el veredicto definitivo')}
    </div>
  </div>
  <div class="tabs" role="tablist" aria-label="Vistas del problema">
    <button class="tab active" type="button" role="tab" aria-selected="true" aria-controls="statement-view" data-tab="statement">Enunciado</button>
    <button class="tab" type="button" role="tab" aria-selected="false" aria-controls="diagram-view" data-tab="diagram">Diagrama</button>
  </div>
  <div id="statement-view" role="tabpanel" aria-label="Enunciado">
    <div class="meta">${tags}</div>
    ${paid}
    <div class="content">${sanitize(question.content)}</div>
    ${hints}
  </div>
  <div id="diagram-view" role="tabpanel" aria-label="Diagrama" hidden>
    <div id="diagram-host"></div>
    <div class="diagram-tools" id="diagram-tools" hidden>
      <button class="icon" type="button" id="paste-image" aria-label="Pegar imagen" data-tip="Pegar imagen del portapapeles (Ctrl+Shift+V)">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>
      </button>
    </div>
    <div class="diagram-toast" id="diagram-toast" hidden></div>
    <div class="diagram-status" id="diagram-status" hidden>
      <p id="diagram-status-text"></p>
      <button type="button" id="diagram-retry" hidden>Reintentar</button>
    </div>
  </div>
<script nonce="${n}">
  const api = acquireVsCodeApi();
  const slug = ${safeJson(question.titleSlug)};
  const problemTitle = ${safeJson(`${question.questionFrontendId}. ${question.title}`)};

  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const views = {
    statement: document.getElementById('statement-view'),
    diagram: document.getElementById('diagram-view'),
  };
  const host = document.getElementById('diagram-host');
  const status = document.getElementById('diagram-status');
  const statusText = document.getElementById('diagram-status-text');
  const retry = document.getElementById('diagram-retry');
  const pasteTools = document.getElementById('diagram-tools');
  const pasteButton = document.getElementById('paste-image');
  const toast = document.getElementById('diagram-toast');

  let frame;
  let ready = false;
  let dirty = false;
  let lastXml;
  let saveTimer;
  let loadTimer;
  let activeTab = 'statement';
  // idle -> loading (leyendo el archivo) -> ready (XML disponible) | error
  let diagramState = 'idle';
  let pasteBusy = false;
  let pendingImage;
  let pendingMerge;
  let pasteTimer;
  let toastTimer;

  function showToast(text, isError) {
    clearTimeout(toastTimer);
    toast.textContent = text;
    toast.classList.toggle('error', !!isError);
    toast.hidden = false;
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, isError ? 6000 : 3000);
  }

  function updatePaste() {
    pasteButton.disabled = pasteBusy;
  }

  function failPaste(message) {
    clearTimeout(pasteTimer);
    pendingImage = undefined;
    pendingMerge = undefined;
    pasteBusy = false;
    updatePaste();
    showToast(message, true);
  }

  function requestPaste() {
    if (diagramState !== 'ready' || !ready || !frame || pasteBusy) return;
    pasteBusy = true;
    updatePaste();
    showToast('Leyendo el portapapeles…', false);
    api.postMessage({ type: 'pasteImage', slug });
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(() => {
      if (pasteBusy) failPaste('No se pudo leer el portapapeles a tiempo.');
    }, 20000);
  }

  // Al salir de la pestana se descarta el pegado en curso sin mostrar error:
  // la respuesta del portapapeles llegara cuando ya no interesa.
  function cancelPaste() {
    if (!pasteBusy) return;
    clearTimeout(pasteTimer);
    pendingImage = undefined;
    pendingMerge = undefined;
    pasteBusy = false;
    updatePaste();
    toast.hidden = true;
  }

  function flushSave() {
    if (!frame || !dirty || !lastXml) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    dirty = false;
    api.postMessage({ type: 'saveDiagram', slug, xml: lastXml });
  }

  function queueSave(xml) {
    lastXml = xml;
    dirty = true;
    if (!frame) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 400);
  }

  function showStatus(text, withRetry) {
    statusText.textContent = text;
    status.hidden = false;
    retry.hidden = !withRetry;
    pasteTools.hidden = true;
  }

  function hideStatus() {
    status.hidden = true;
  }

  function send(message) {
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage(JSON.stringify(message), 'https://embed.diagrams.net');
  }

  function requestDiagram() {
    if (diagramState !== 'idle') return;
    diagramState = 'loading';
    showStatus('Cargando diagrama…', false);
    api.postMessage({ type: 'loadDiagram', slug });
  }

  function ensureDiagram() {
    if (frame || diagramState !== 'ready' || !lastXml) return;

    showStatus('Cargando draw.io…', false);
    frame = document.createElement('iframe');
    frame.title = 'draw.io: ' + problemTitle;
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.src = 'https://embed.diagrams.net/?embed=1&proto=json&spin=1&libraries=1&noSaveBtn=1&noExitBtn=1&saveAndExit=0&configure=1';
    host.appendChild(frame);

    loadTimer = setTimeout(() => {
      if (!ready) {
        showStatus('No se pudo cargar draw.io. Comprueba tu conexión.', true);
      }
    }, 5000);
  }

  function activate(name) {
    activeTab = name;
    tabs.forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    Object.keys(views).forEach((key) => {
      const view = views[key];
      if (view) view.hidden = key !== name;
    });

    if (name === 'diagram') {
      if (diagramState === 'idle') requestDiagram();
      else if (diagramState === 'ready') ensureDiagram();
    } else {
      cancelPaste();
      flushSave();
    }
  }

  retry.addEventListener('click', () => {
    if (!frame) return;
    clearTimeout(loadTimer);
    frame.remove();
    frame = undefined;
    ready = false;
    ensureDiagram();
  });

  function parseMessage(data) {
    if (typeof data !== 'string') return data;
    try {
      return JSON.parse(data);
    } catch {
      return undefined;
    }
  }

  function handleDrawio(data) {
    const message = parseMessage(data);
    if (!message || typeof message.event !== 'string') return;

    switch (message.event) {
      case 'configure':
        send({
          action: 'configure',
          config: {
            useInternalClipboard: true,
            suppressNewWindows: true,
            // Ctrl+V sigue siendo el pegado normal de draw.io (texto y formas).
            // Ctrl+Shift+V se reenvia al panel para pegar una imagen.
            passThroughKeys: [{ key: 'v', ctrl: true, shift: true, command: 'pasteImage' }],
          },
        });
        break;
      case 'init':
        ready = true;
        clearTimeout(loadTimer);
        hideStatus();
        pasteTools.hidden = false;
        if (lastXml) {
          send({
            action: 'load',
            xml: lastXml,
            autosave: 1,
            exportProtocol: true,
            dark:
              document.body.classList.contains('vscode-dark') ||
              document.body.classList.contains('vscode-high-contrast'),
            title: problemTitle,
          });
        }
        break;
      case 'autosave':
      case 'save':
        if (typeof message.xml === 'string' && message.xml) queueSave(message.xml);
        break;
      case 'shortcut':
        if (message.command === 'pasteImage') requestPaste();
        break;
      case 'getDiff':
        // Respuesta de draw.io con el XML completo actual: sobre el se
        // inserta la imagen. Asi el merge solo anade la celda nueva.
        if (!pendingImage) break;
        if (typeof message.xml !== 'string' || !message.xml) {
          failPaste('draw.io no devolvio el diagrama actual.');
          break;
        }
        {
          const image = pendingImage;
          pendingImage = undefined;
          clearTimeout(pasteTimer);
          api.postMessage({
            type: 'insertDiagramImage',
            slug,
            xml: message.xml,
            dataUri: image.dataUri,
            width: image.width,
            height: image.height,
          });
          pasteTimer = setTimeout(() => {
            if (pasteBusy) failPaste('No se pudo preparar la imagen para el diagrama.');
          }, 15000);
        }
        break;
      case 'merge':
        if (!pasteBusy) break;
        clearTimeout(pasteTimer);
        if (message.error) {
          pendingMerge = undefined;
          failPaste('draw.io no pudo insertar la imagen.');
        } else {
          pasteBusy = false;
          if (pendingMerge) {
            lastXml = pendingMerge;
            queueSave(lastXml);
          }
          pendingMerge = undefined;
          updatePaste();
          showToast('Imagen pegada en el diagrama.', false);
        }
        break;
      case 'export': {
        const data =
          typeof message.data === 'string'
            ? message.data
            : typeof message.xml === 'string'
              ? message.xml
              : undefined;
        if (message.format && data) {
          api.postMessage({
            type: 'exportDiagram',
            slug,
            format: message.format,
            data,
          });
        }
        break;
      }
      case 'openLink':
        if (typeof message.href === 'string') {
          api.postMessage({ type: 'openLink', href: message.href });
        }
        break;
    }
  }

  function handleExtension(message) {
    if (!message || message.slug !== slug) return;

    if (message.type === 'clipboardImage') {
      if (!pasteBusy || activeTab !== 'diagram' || !ready) return;
      if (typeof message.dataUri !== 'string' || !message.dataUri) {
        failPaste('El portapapeles no contiene una imagen valida.');
        return;
      }
      pendingImage = {
        dataUri: message.dataUri,
        width: Number(message.width),
        height: Number(message.height),
      };
      clearTimeout(pasteTimer);
      send({ action: 'getDiff' });
      pasteTimer = setTimeout(() => {
        if (pasteBusy) failPaste('draw.io no respondio a tiempo.');
      }, 8000);
      return;
    }

    if (message.type === 'diagramImageMerged') {
      if (!pasteBusy) return;
      if (typeof message.xml !== 'string' || !message.xml) {
        failPaste('No se pudo preparar la imagen para el diagrama.');
        return;
      }
      // No se guarda como XML del diagrama hasta que draw.io confirme el merge:
      // si falla, el archivo conserva el ultimo estado bueno.
      pendingMerge = message.xml;
      clearTimeout(pasteTimer);
      send({ action: 'merge', xml: pendingMerge });
      pasteTimer = setTimeout(() => {
        if (pasteBusy) failPaste('draw.io no confirmo la insercion de la imagen.');
      }, 15000);
      return;
    }

    if (message.type === 'pasteImageError') {
      failPaste(message.message || 'No se pudo pegar la imagen.');
      return;
    }

    if (message.type === 'diagramData') {
      if (typeof message.xml !== 'string' || !message.xml) {
        diagramState = 'error';
        showStatus('El diagrama no tiene contenido válido.', false);
        return;
      }
      lastXml = message.xml;
      diagramState = 'ready';
      if (activeTab === 'diagram') ensureDiagram();
      return;
    }

    if (message.type === 'diagramError') {
      diagramState = 'error';
      showStatus(message.message || 'No se pudo cargar el diagrama.', false);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.origin === 'https://embed.diagrams.net') {
      handleDrawio(event.data);
      return;
    }
    if (event.data && typeof event.data === 'object' && typeof event.data.type === 'string') {
      handleExtension(event.data);
    }
  });

  document.querySelectorAll('button[data-action]').forEach((button) => {
    button.addEventListener('click', () => api.postMessage({ type: button.dataset.action, slug }));
  });
  pasteButton.addEventListener('click', requestPaste);
  document.addEventListener('keydown', (event) => {
    if (activeTab !== 'diagram') return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'v') {
      event.preventDefault();
      requestPaste();
    }
  });
  tabs.forEach((tab) => tab.addEventListener('click', () => activate(tab.dataset.tab)));
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushSave();
  });
</script>
</body>
</html>`;
}

interface WebviewMessage {
  type?: string;
  slug?: string;
  xml?: string;
  format?: string;
  data?: string;
  href?: string;
  dataUri?: string;
  width?: number;
  height?: number;
}

interface DiagramTarget {
  uri?: vscode.Uri;
  error?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reportDiagramError(error: unknown): void {
  void vscode.window.showErrorMessage(`LeetCode: ${errorMessage(error)}`);
}

export class StatementPanel {
  private static panel: vscode.WebviewPanel | undefined;
  private static currentSlug: string | undefined;
  private static diagrams = new Map<string, DiagramTarget>();

  /**
   * Pinta el enunciado sin tocar el disco ni esperar a draw.io. El diagrama se
   * pide aparte cuando el usuario abre su pestaña.
   */
  static show(question: Question): void {
    const slug = question.titleSlug;

    if (StatementPanel.panel && StatementPanel.currentSlug === slug) {
      // No repintamos: el iframe de draw.io conserva su estado.
      StatementPanel.panel.reveal(undefined, true);
      return;
    }

    let target: DiagramTarget;
    try {
      target = { uri: diagramUri(question) };
    } catch (error) {
      target = { error: errorMessage(error) };
    }

    StatementPanel.diagrams.set(slug, target);

    if (!StatementPanel.panel) {
      const panel = vscode.window.createWebviewPanel(
        'leetcode.statement',
        'LeetCode',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      panel.onDidDispose(() => {
        StatementPanel.panel = undefined;
        StatementPanel.currentSlug = undefined;
        StatementPanel.diagrams.clear();
      });
      panel.webview.onDidReceiveMessage((message: WebviewMessage) =>
        StatementPanel.handleMessage(message),
      );
      StatementPanel.panel = panel;
    }

    StatementPanel.currentSlug = slug;
    StatementPanel.panel.title = `${question.questionFrontendId}. ${question.title}`;
    StatementPanel.panel.webview.html = render(question);
  }

  private static post(message: unknown): void {
    void StatementPanel.panel?.webview.postMessage(message);
  }

  private static async handleMessage(message: WebviewMessage): Promise<void> {
    const slug = message?.slug;
    switch (message?.type) {
      case 'open':
        void vscode.commands.executeCommand('leetcode.openFile', slug);
        break;
      case 'local':
        void vscode.commands.executeCommand('leetcode.runLocal', slug);
        break;
      case 'debug':
        void vscode.commands.executeCommand('leetcode.debugLocal', slug);
        break;
      case 'addtest':
        void vscode.commands.executeCommand('leetcode.addTestCase', slug);
        break;
      case 'run':
        void vscode.commands.executeCommand('leetcode.runRemote', slug);
        break;
      case 'submit':
        void vscode.commands.executeCommand('leetcode.submit', slug);
        break;
      case 'pasteImage': {
        if (!slug || StatementPanel.currentSlug !== slug) return;
        try {
          const image = await readClipboardImage();
          if (StatementPanel.currentSlug !== slug) return;
          StatementPanel.post({
            type: 'clipboardImage',
            slug,
            dataUri: image.dataUri,
            width: image.width,
            height: image.height,
          });
        } catch (error) {
          if (StatementPanel.currentSlug !== slug) return;
          StatementPanel.post({
            type: 'pasteImageError',
            slug,
            message: errorMessage(error),
          });
        }
        break;
      }
      case 'insertDiagramImage': {
        if (!slug || StatementPanel.currentSlug !== slug) return;
        try {
          const merged = insertDiagramImage(message.xml ?? '', {
            dataUri: message.dataUri ?? '',
            width: Number(message.width ?? 0),
            height: Number(message.height ?? 0),
          });
          StatementPanel.post({ type: 'diagramImageMerged', slug, xml: merged.xml });
        } catch (error) {
          StatementPanel.post({
            type: 'pasteImageError',
            slug,
            message: errorMessage(error),
          });
        }
        break;
      }
      case 'loadDiagram': {
        if (!slug || StatementPanel.currentSlug !== slug) return;

        const target = StatementPanel.diagrams.get(slug);
        if (!target?.uri) {
          StatementPanel.post({
            type: 'diagramError',
            slug,
            message: target?.error ?? 'No se pudo abrir el diagrama de este problema.',
          });
          return;
        }

        try {
          const xml = await readDiagram(target.uri);
          if (StatementPanel.currentSlug !== slug) return;
          StatementPanel.post({ type: 'diagramData', slug, xml });
        } catch (error) {
          if (StatementPanel.currentSlug !== slug) return;
          StatementPanel.post({
            type: 'diagramError',
            slug,
            message: errorMessage(error),
          });
        }
        break;
      }
      case 'saveDiagram': {
        const uri = slug ? StatementPanel.diagrams.get(slug)?.uri : undefined;
        if (!uri) {
          reportDiagramError('No se pudo guardar el diagrama: falta la carpeta del problema.');
          return;
        }
        try {
          await writeDiagram(uri, message.xml ?? '');
        } catch (error) {
          reportDiagramError(error);
        }
        break;
      }
      case 'exportDiagram': {
        const uri = slug ? StatementPanel.diagrams.get(slug)?.uri : undefined;
        if (!uri) {
          reportDiagramError('No se pudo exportar el diagrama: falta la carpeta del problema.');
          return;
        }
        try {
          const target = await writeDiagramExport(uri, message.format ?? '', message.data ?? '');
          void vscode.window.showInformationMessage(
            `LeetCode: diagrama exportado en ${vscode.workspace.asRelativePath(target)}.`,
          );
        } catch (error) {
          reportDiagramError(error);
        }
        break;
      }
      case 'openLink':
        try {
          const uri = vscode.Uri.parse(message.href ?? '');
          if (uri.scheme !== 'http' && uri.scheme !== 'https') {
            throw new Error('Enlace no permitido.');
          }
          await vscode.env.openExternal(uri);
        } catch (error) {
          reportDiagramError(error);
        }
        break;
    }
  }
}
