import * as vscode from 'vscode';
import type { Question } from '../api/types';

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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'nonce-${n}' 'unsafe-inline'; script-src 'nonce-${n}'; font-src https: data:;">
<style nonce="${n}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); line-height: 1.6; padding: 0 0 4rem; }
  .toolbar { position: sticky; top: 0; display: flex; gap: 10px; align-items: center; padding: 10px 20px;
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
  .meta { padding: 0 24px 8px; }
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
  <div class="meta">${tags}</div>
  ${paid}
  <div class="content">${sanitize(question.content)}</div>
  ${hints}
<script nonce="${n}">
  const api = acquireVsCodeApi();
  const slug = ${JSON.stringify(question.titleSlug)};
  document.querySelectorAll('button[data-action]').forEach((button) => {
    button.addEventListener('click', () => api.postMessage({ type: button.dataset.action, slug }));
  });
</script>
</body>
</html>`;
}

export class StatementPanel {
  private static panel: vscode.WebviewPanel | undefined;

  static show(question: Question): void {
    if (StatementPanel.panel) {
      // Mantiene su columna y no roba el foco al editor de la solucion.
      StatementPanel.panel.reveal(undefined, true);
    } else {
      const panel = vscode.window.createWebviewPanel(
        'leetcode.statement',
        'LeetCode',
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true },
      );
      panel.onDidDispose(() => {
        StatementPanel.panel = undefined;
      });
      panel.webview.onDidReceiveMessage((message: { type?: string; slug?: string }) => {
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
        }
      });
      StatementPanel.panel = panel;
    }

    StatementPanel.panel.title = `${question.questionFrontendId}. ${question.title}`;
    StatementPanel.panel.webview.html = render(question);
  }
}
