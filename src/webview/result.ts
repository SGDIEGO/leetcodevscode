import * as vscode from 'vscode';
import type { JudgeResult } from '../api/types';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function block(title: string, body: string | undefined, language = ''): string {
  if (!body) {
    return '';
  }
  return `<section><h3>${title}</h3><pre><code class="language-${language}">${escapeHtml(body)}</code></pre></section>`;
}

function render(title: string, result: JudgeResult, kind: 'run' | 'submit'): string {
  const verdictClass = result.accepted ? 'ok' : 'ko';
  const verdict = result.accepted ? 'Aceptado' : result.statusMsg;

  const counters =
    result.totalTestcases > 0
      ? `<p class="counters">${result.totalCorrect}/${result.totalTestcases} casos correctos</p>`
      : '';

  const stats = [result.runtime ? `Tiempo: ${result.runtime}` : '', result.memory ? `Memoria: ${result.memory}` : '']
    .filter(Boolean)
    .join(' · ');

  const details = [
    block('Error de compilacion', result.compileError),
    block('Error en ejecucion', result.runtimeError),
    block('Ultima entrada', result.lastTestcase),
    block('Salida esperada', result.expectedOutput),
    block('Tu salida', result.codeOutput),
    block('stdout', result.stdOutput),
  ]
    .filter(Boolean)
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 20px 24px; line-height: 1.55; }
  h1 { font-size: 1rem; font-weight: 600; margin: 0 0 4px; }
  .verdict { display: inline-block; font-size: 0.95rem; font-weight: 600; padding: 6px 14px; border-radius: 6px; margin: 12px 0; }
  .verdict.ok { background: rgba(46,160,67,.18); color: #3fb950; }
  .verdict.ko { background: rgba(248,81,73,.18); color: #f85149; }
  .counters, .stats { color: var(--vscode-descriptionForeground); font-size: 0.85rem; margin: 4px 0; }
  section { margin-top: 18px; }
  h3 { font-size: 0.8rem; text-transform: uppercase; letter-spacing: .05em; color: var(--vscode-descriptionForeground); margin: 0 0 6px; }
  pre { background: var(--vscode-textCodeBlock-background); padding: 10px 12px; border-radius: 6px; overflow-x: auto; margin: 0; }
  code { font-family: var(--vscode-editor-font-family); font-size: 0.88em; white-space: pre-wrap; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <div class="verdict ${verdictClass}">${escapeHtml(verdict)}</div>
  ${counters}
  ${stats ? `<p class="stats">${escapeHtml(stats)}</p>` : ''}
  ${details}
  ${kind === 'run' ? '<p class="stats">Ejecucion sobre los ejemplos. El veredicto definitivo lo da "Enviar".</p>' : ''}
</body>
</html>`;
}

let panel: vscode.WebviewPanel | undefined;

export function showJudgeResult(title: string, result: JudgeResult, kind: 'run' | 'submit'): void {
  if (!panel) {
    panel = vscode.window.createWebviewPanel(
      'leetcode.result',
      'Resultado',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: false },
    );
    panel.onDidDispose(() => {
      panel = undefined;
    });
  }
  panel.title = kind === 'submit' ? 'Envio' : 'Ejecucion';
  panel.webview.html = render(title, result, kind);
  panel.reveal(undefined, true);
}
