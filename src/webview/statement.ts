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
  .toolbar { position: sticky; top: 0; display: flex; gap: 8px; align-items: center; padding: 12px 20px;
             background: var(--vscode-editor-background); border-bottom: 1px solid var(--vscode-panel-border); z-index: 2; }
  .toolbar h1 { font-size: 1.05rem; margin: 0 auto 0 0; font-weight: 600; }
  button { font-family: inherit; font-size: 0.85rem; padding: 5px 12px; border: none; border-radius: 4px;
           cursor: pointer; background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button:hover { background: var(--vscode-button-hoverBackground); }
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
    <button data-action="open" title="Abre la solucion de este problema en el editor">Abrir archivo</button>
    <button class="secondary" data-action="local" title="Compila con g++ y ejecuta los ejemplos en tu equipo. No envia nada a LeetCode.">Probar local</button>
    <button class="secondary" data-action="run" title="Ejecuta contra el juez con los ejemplos. No cuenta como envio.">Ejecutar en LeetCode</button>
    <button data-action="submit" title="Envia la solucion y obtiene el veredicto definitivo.">Enviar</button>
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
