import * as vscode from 'vscode';
import {
  AuthError,
  bindSecrets,
  clearSession,
  getCredentials,
  parseCookieInput,
  refreshCsrf,
  saveCsrf,
  saveSession,
} from './api/base';
import { getDailyChallenge, getQuestion, getUserStatus, initGraphql, listProblems } from './api/graphql';
import { runRemote, submitRemote } from './api/judge';
import type { Question } from './api/types';
import { JsonStore } from './cache/store';
import {
  activeProblem,
  ensureSolution,
  problemRefFromUri,
  type ProblemRef,
} from './editor/workspace';
import { ProblemProvider } from './problems/provider';
import { LeetCodeTests } from './runner/controller';
import { buildDataInput } from './runner/cpp/harness';
import { executeLocal, resetCompilerCache } from './runner/local';
import { showJudgeResult } from './webview/result';
import { StatementPanel } from './webview/statement';

let output!: vscode.OutputChannel;
let statusBar!: vscode.StatusBarItem;
let extensionContext: vscode.ExtensionContext;
let lastProblem: { slug: string; question: Question } | undefined;

export function activate(context: vscode.ExtensionContext): void {
  extensionContext = context;
  output = vscode.window.createOutputChannel('LeetCode');
  bindSecrets(context.secrets);
  initGraphql(new JsonStore(vscode.Uri.joinPath(context.globalStorageUri, 'cache')));

  const provider = new ProblemProvider();
  const tests = new LeetCodeTests(context, output);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = 'leetcode.signIn';
  statusBar.text = '$(account) LeetCode';
  statusBar.tooltip = 'Conectar cuenta de LeetCode';
  statusBar.show();

  context.subscriptions.push(
    output,
    statusBar,
    tests,
    vscode.window.registerTreeDataProvider('leetcode.problems', provider),
    vscode.commands.registerCommand('leetcode.openProblem', (slug?: string) => openProblem(slug)),
    vscode.commands.registerCommand('leetcode.openFile', () => openFile()),
    vscode.commands.registerCommand('leetcode.searchProblems', () => searchProblems()),
    vscode.commands.registerCommand('leetcode.dailyChallenge', () => dailyChallenge()),
    vscode.commands.registerCommand('leetcode.refreshProblems', () => provider.refresh()),
    vscode.commands.registerCommand('leetcode.loadMore', () => provider.loadMore()),
    vscode.commands.registerCommand('leetcode.openStatement', () => openStatement()),
    vscode.commands.registerCommand('leetcode.runLocal', () => runLocalCommand()),
    vscode.commands.registerCommand('leetcode.runRemote', () => runRemoteCommand()),
    vscode.commands.registerCommand('leetcode.submit', () => submitCommand()),
    vscode.commands.registerCommand('leetcode.signIn', () => signIn()),
    vscode.commands.registerCommand('leetcode.signInHelp', () => showSignInHelp()),
    vscode.commands.registerCommand('leetcode.signOut', () => signOut()),
    vscode.commands.registerCommand('leetcode.accountMenu', () => accountMenu()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('leetcode.cpp')) {
        resetCompilerCache();
      }
      if (event.affectsConfiguration('leetcode.workspace.folder')) {
        provider.reset();
        void provider.loadMore();
      }
    }),
  );

  void refreshStatus();
  void provider.loadMore();
}

export function deactivate(): void {
  // nada que limpiar: todo esta en subscriptions
}

function report(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  output.appendLine(`[error] ${message}`);

  if (error instanceof AuthError) {
    void vscode.window.showErrorMessage(`LeetCode: ${message}`, 'Iniciar sesion').then((choice) => {
      if (choice) {
        void vscode.commands.executeCommand('leetcode.signIn');
      }
    });
    return;
  }
  void vscode.window.showErrorMessage(`LeetCode: ${message}`);
}

async function refreshStatus(): Promise<void> {
  const credentials = await getCredentials();
  if (!credentials) {
    statusBar.text = '$(account) LeetCode';
    statusBar.tooltip = 'Conectar cuenta de LeetCode';
    statusBar.command = 'leetcode.signIn';
    return;
  }

  statusBar.text = '$(sync~spin) LeetCode';
  try {
    const user = await getUserStatus();
    if (user.isSignedIn && user.username) {
      statusBar.text = `$(account) ${user.username}`;
      statusBar.tooltip = `LeetCode: conectado como ${user.username}`;
      statusBar.command = 'leetcode.accountMenu';
    } else {
      statusBar.text = '$(warning) LeetCode: sesion expirada';
      statusBar.tooltip = 'Vuelve a conectar tu cuenta';
      statusBar.command = 'leetcode.signIn';
    }
  } catch {
    statusBar.text = '$(warning) LeetCode: sin conexion';
    statusBar.tooltip = 'No pude validar la sesion';
    statusBar.command = 'leetcode.signIn';
  }
}

async function accountMenu(): Promise<void> {
  const choice = await vscode.window.showQuickPick(
    [
      { label: '$(refresh) Refrescar estado', action: 'refresh' },
      { label: '$(sign-out) Cerrar sesion', action: 'signout' },
    ],
    { title: 'LeetCode' },
  );
  if (!choice) {
    return;
  }
  if (choice.action === 'refresh') {
    await refreshStatus();
  } else {
    await signOut();
  }
}

async function signOut(): Promise<void> {
  await clearSession();
  await refreshStatus();
  void vscode.window.showInformationMessage('Sesion de LeetCode cerrada.');
}

async function signIn(): Promise<void> {
  const raw = await vscode.window.showInputBox({
    title: 'LeetCode: conectar cuenta',
    prompt:
      'Pega el valor de LEETCODE_SESSION (o la cookie completa). Usa "LeetCode: Como conectar mi cuenta" si necesitas ayuda.',
    placeHolder: 'LEETCODE_SESSION=...',
    password: true,
    ignoreFocusOut: true,
  });
  if (raw === undefined) {
    return;
  }

  const parsed = parseCookieInput(raw);
  const session = parsed.session;
  if (!session) {
    void vscode.window.showErrorMessage(
      'No encontre LEETCODE_SESSION en el valor pegado. Revisa las instrucciones.',
    );
    return;
  }

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Validando sesion de LeetCode...' },
      async () => {
        await saveSession(session, parsed.csrf);
        const csrf = parsed.csrf ?? (await refreshCsrf(session));
        await saveCsrf(csrf);
        const user = await getUserStatus();
        if (!user.isSignedIn) {
          await clearSession();
          throw new AuthError('La cookie no es valida o ya expiro.');
        }
        void vscode.window.showInformationMessage(
          `Conectado a LeetCode como ${user.username ?? 'usuario'}.`,
        );
      },
    );
  } catch (error) {
    report(error);
  }
  await refreshStatus();
}

function showSignInHelp(): void {
  const panel = vscode.window.createWebviewPanel(
    'leetcode.signInHelp',
    'Conectar LeetCode',
    vscode.ViewColumn.Active,
    { enableScripts: false },
  );

  panel.webview.html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); line-height: 1.65;
         padding: 24px 32px; max-width: 780px; }
  h1 { font-size: 1.15rem; }
  h2 { font-size: 0.95rem; margin-top: 26px; }
  code { background: var(--vscode-textCodeBlock-background); padding: 2px 6px; border-radius: 4px;
         font-family: var(--vscode-editor-font-family); }
  ol li { margin-bottom: 10px; }
  .note { border-left: 3px solid var(--vscode-editorWarning-foreground); padding: 8px 14px;
          background: var(--vscode-textBlockQuote-background); margin: 18px 0; }
</style>
</head>
<body>
  <h1>Conectar tu cuenta de LeetCode</h1>
  <p>LeetCode no ofrece OAuth ni una API publica de acceso. La unica forma de actuar en tu
     nombre es reutilizar la sesion de tu navegador, y esa sesion vive en una cookie.</p>
  <p>La extension nunca ve tu contrasena: solo guarda el token de sesion, cifrado por el sistema
     operativo, y lo descarta cuando cierra sesion o expira.</p>

  <h2>Pasos</h2>
  <ol>
    <li>Inicia sesion en <code>https://leetcode.com</code> con el navegador que uses normalmente
        (puedes usar Google: el login ocurre en LeetCode, no aqui).</li>
    <li>Abre las herramientas de desarrollo con <code>F12</code> y ve a la pestana
        <strong>Application</strong> (Chrome/Edge) o <strong>Storage</strong> (Firefox).</li>
    <li>Entra en <strong>Cookies &rarr; https://leetcode.com</strong>.</li>
    <li>Copia el valor de <code>LEETCODE_SESSION</code>.</li>
    <li>Ejecuta el comando <strong>LeetCode: Iniciar sesion</strong> y pegalo.</li>
  </ol>

  <div class="note">
    <strong>Alternativa mas rapida:</strong> en la pestana <strong>Console</strong> ejecuta
    <code>copy(document.cookie)</code> y pega el resultado. La extension acepta la cookie
    completa y extrae lo que necesita.
  </div>

  <h2>Privacidad</h2>
  <p>El token se guarda en el almacen seguro de VS Code (<code>SecretStorage</code>), nunca en
     <code>settings.json</code> ni en el repositorio. Puedes revocarlo en cualquier momento con
     <strong>LeetCode: Cerrar sesion</strong>, o desde LeetCode cerrando todas las sesiones.</p>
</body>
</html>`;
}

async function openProblem(slug?: string): Promise<void> {
  try {
    const target = slug ?? (await pickProblem());
    if (!target) {
      return;
    }

    const question = await getQuestion(target);
    lastProblem = { slug: target, question };
    const { uri } = await ensureSolution(question);

    await vscode.window.showTextDocument(uri, { preview: false });
    StatementPanel.show(question);
  } catch (error) {
    report(error);
  }
}

async function openFile(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor && problemRefFromUri(editor.document.uri)) {
    await vscode.window.showTextDocument(editor.document, { preview: false });
    return;
  }
  if (!lastProblem) {
    void vscode.window.showWarningMessage('Abre un problema primero.');
    return;
  }
  const { uri } = await ensureSolution(lastProblem.question);
  await vscode.window.showTextDocument(uri, { preview: false });
}

async function openStatement(): Promise<void> {
  const ref = await activeProblem();
  const slug = ref?.slug ?? lastProblem?.slug;
  if (!slug) {
    void vscode.window.showWarningMessage('Abre un problema primero.');
    return;
  }
  try {
    const question = await getQuestion(slug);
    lastProblem = { slug, question };
    StatementPanel.show(question);
  } catch (error) {
    report(error);
  }
}

async function searchProblems(): Promise<void> {
  const slug = await pickProblem();
  if (slug) {
    await openProblem(slug);
  }
}

async function dailyChallenge(): Promise<void> {
  try {
    const daily = await getDailyChallenge();
    await openProblem(daily.question.titleSlug);
  } catch (error) {
    report(error);
  }
}

interface ProblemQuickItem extends vscode.QuickPickItem {
  slug: string;
}

async function pickProblem(): Promise<string | undefined> {
  const quickPick = vscode.window.createQuickPick<ProblemQuickItem>();
  quickPick.placeholder = 'Busca un problema por titulo o numero';
  quickPick.matchOnDescription = true;
  quickPick.busy = true;

  let sequence = 0;
  let timer: NodeJS.Timeout | undefined;

  const load = async (search: string): Promise<void> => {
    const current = ++sequence;
    try {
      const page = await listProblems(0, 50, search.trim() || undefined);
      if (current !== sequence) {
        return;
      }
      quickPick.items = page.questions.map((problem) => ({
        label: `${problem.frontendQuestionId}. ${problem.title}`,
        description: problem.difficulty,
        detail: problem.topicTags.map((tag) => tag.name).join(' · '),
        slug: problem.titleSlug,
      }));
    } catch (error) {
      if (current === sequence) {
        report(error);
      }
    } finally {
      if (current === sequence) {
        quickPick.busy = false;
      }
    }
  };

  quickPick.onDidChangeValue((value) => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      quickPick.busy = true;
      void load(value);
    }, 250);
  });

  return new Promise<string | undefined>((resolve) => {
    quickPick.onDidAccept(() => {
      resolve(quickPick.selectedItems[0]?.slug);
      quickPick.hide();
    });
    quickPick.onDidHide(() => {
      if (timer) {
        clearTimeout(timer);
      }
      resolve(undefined);
      quickPick.dispose();
    });
    quickPick.show();
    void load('');
  });
}

async function requireActiveProblem(): Promise<ProblemRef | undefined> {
  const ref = await activeProblem();
  if (ref) {
    return ref;
  }

  const slug = await pickProblem();
  if (!slug) {
    return undefined;
  }

  const question = await getQuestion(slug);
  lastProblem = { slug, question };
  const { uri } = await ensureSolution(question);
  await vscode.window.showTextDocument(uri, { preview: false });
  StatementPanel.show(question);
  return { slug, solutionUri: uri };
}

async function currentCode(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
  if (open) {
    return open.getText();
  }
  const document = await vscode.workspace.openTextDocument(uri);
  return document.getText();
}

async function runLocalCommand(): Promise<void> {
  const ref = await requireActiveProblem();
  if (!ref) {
    return;
  }

  try {
    const question = await getQuestion(ref.slug);
    const execution = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Compilando y ejecutando...' },
      () => executeLocal(question, ref.solutionUri, extensionContext),
    );

    if (execution.compileError) {
      output.clear();
      output.appendLine(execution.compileError);
      output.show(true);
      void vscode.window.showErrorMessage('La compilacion fallo. Revisa el panel "LeetCode".');
      return;
    }

    const passed = execution.cases.filter((item) => item.passed).length;
    output.clear();
    for (const item of execution.cases) {
      output.appendLine(`Ejemplo ${item.index + 1}: ${item.passed ? 'OK' : 'FALLO'}`);
      if (item.detail) {
        output.appendLine(item.detail);
      }
      output.appendLine('');
    }
    output.show(true);

    void vscode.window.showInformationMessage(
      `Local: ${passed}/${execution.cases.length} ejemplos correctos (aprox.).`,
    );
  } catch (error) {
    report(error);
  }
}

async function runRemoteCommand(): Promise<void> {
  const ref = await requireActiveProblem();
  if (!ref) {
    return;
  }

  try {
    const question = await getQuestion(ref.slug);
    const code = await currentCode(ref.solutionUri);
    const dataInput = buildDataInput(question);

    const result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Ejecutando en LeetCode...' },
      () => runRemote(ref.slug, question.questionId, code, dataInput),
    );

    output.appendLine(
      `[remoto] ${ref.slug}: ${result.statusMsg} (${result.totalCorrect}/${result.totalTestcases})`,
    );
    showJudgeResult(`${question.questionId}. ${question.title}`, result, 'run');
  } catch (error) {
    report(error);
  }
}

async function submitCommand(): Promise<void> {
  const ref = await requireActiveProblem();
  if (!ref) {
    return;
  }

  try {
    const question = await getQuestion(ref.slug);
    const code = await currentCode(ref.solutionUri);

    const result = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Enviando a LeetCode...' },
      () => submitRemote(ref.slug, question.questionId, code),
    );

    output.appendLine(`[envio] ${ref.slug}: ${result.statusMsg}`);
    showJudgeResult(`${question.questionId}. ${question.title}`, result, 'submit');
  } catch (error) {
    report(error);
  }
}
