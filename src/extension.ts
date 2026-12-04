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
import { initTagCatalog } from './api/tags';
import type { FilterState, Question } from './api/types';
import { JsonStore } from './cache/store';
import { closeBrowser, findBrowser, launchLogin, openGoogleSignIn, waitForSession } from './auth/browser';
import {
  ensureSolution,
  findSingleSolution,
  problemRefFromUri,
  type ProblemRef,
} from './editor/workspace';
import { pickDifficulty, pickFilterState, pickTags } from './problems/filterPicker';
import {
  describeFilters,
  difficultyFromApi,
  hasFilters,
  loadFilters,
  saveFilters,
} from './problems/filters';
import { ProblemProvider } from './problems/provider';
import { LeetCodeTests } from './runner/controller';
import {
  listDebugCases,
  prepareDebug,
  readDebugResults,
  type DebugCaseSelection,
  type DebugSessionInfo,
} from './runner/cpp/debug';
import { buildDataInput, normalizeTypeName, parseMetaData } from './runner/cpp/harness';
import { CompileError } from './runner/cpp/execute';
import {
  addCustomTest,
  ensureCustomTestsFile,
  readCustomTests,
  removeCustomTest,
} from './runner/cpp/tests';
import { formatCustomCase, validateCustomCase, type CustomCase } from './runner/cpp/tests-format';
import { executeLocal, resetCompilerCache } from './runner/local';
import { showJudgeResult } from './webview/result';
import { StatementPanel } from './webview/statement';

const CURRENT_PROBLEM_KEY = 'leetcode.currentProblem';

let output!: vscode.OutputChannel;
let statusBar!: vscode.StatusBarItem;
let problemStatus!: vscode.StatusBarItem;
let extensionContext: vscode.ExtensionContext;
let provider!: ProblemProvider;
let storedFilters: FilterState = {};
let currentSlug: string | undefined;

export function activate(context: vscode.ExtensionContext): void {
  extensionContext = context;
  output = vscode.window.createOutputChannel('LeetCode');
  bindSecrets(context.secrets);

  const store = new JsonStore(vscode.Uri.joinPath(context.globalStorageUri, 'cache'));
  initGraphql(store);
  initTagCatalog(store, (line) => output.appendLine(line));

  storedFilters = loadFilters(context);
  currentSlug = context.workspaceState.get<{ slug?: string }>(CURRENT_PROBLEM_KEY)?.slug;

  provider = new ProblemProvider(storedFilters);
  const tests = new LeetCodeTests(context, output);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = 'leetcode.signIn';
  statusBar.text = '$(account) LeetCode';
  statusBar.tooltip = 'Conectar cuenta de LeetCode';
  statusBar.show();

  problemStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  problemStatus.command = 'leetcode.openStatement';
  problemStatus.tooltip = 'Abrir el enunciado del problema actual';
  problemStatus.hide();

  context.subscriptions.push(
    output,
    statusBar,
    problemStatus,
    tests,
    vscode.window.registerTreeDataProvider('leetcode.problems', provider),
    vscode.commands.registerCommand('leetcode.openProblem', (arg?: unknown) =>
      openProblem(asSlug(arg)),
    ),
    vscode.commands.registerCommand('leetcode.openFile', (arg?: unknown) => openFile(arg)),
    vscode.commands.registerCommand('leetcode.searchProblems', () => searchProblems()),
    vscode.commands.registerCommand('leetcode.dailyChallenge', () => dailyChallenge()),
    vscode.commands.registerCommand('leetcode.refreshProblems', () => provider.refresh()),
    vscode.commands.registerCommand('leetcode.loadMore', () => provider.loadMore()),
    vscode.commands.registerCommand('leetcode.filterProblems', () => filterProblems()),
    vscode.commands.registerCommand('leetcode.clearProblemFilters', () => clearProblemFilters()),
    vscode.commands.registerCommand('leetcode.openStatement', (arg?: unknown) =>
      openStatement(arg),
    ),
    vscode.commands.registerCommand('leetcode.runLocal', (arg?: unknown) => runLocalCommand(arg)),
    vscode.commands.registerCommand('leetcode.debugLocal', (arg?: unknown) =>
      debugLocalCommand(arg),
    ),
    vscode.commands.registerCommand('leetcode.addTestCase', (arg?: unknown) =>
      addTestCaseCommand(arg),
    ),
    vscode.commands.registerCommand('leetcode.editTestCases', (arg?: unknown) =>
      editTestCasesCommand(arg),
    ),
    vscode.commands.registerCommand('leetcode.removeTestCase', (arg?: unknown) =>
      removeTestCaseCommand(arg),
    ),
    vscode.commands.registerCommand('leetcode.runRemote', (arg?: unknown) =>
      runRemoteCommand(arg),
    ),
    vscode.commands.registerCommand('leetcode.submit', (arg?: unknown) => submitCommand(arg)),
    vscode.commands.registerCommand('leetcode.signIn', () => signIn()),
    vscode.commands.registerCommand('leetcode.signInManual', () => signInManual()),
    vscode.commands.registerCommand('leetcode.signInHelp', () => showSignInHelp()),
    vscode.commands.registerCommand('leetcode.signOut', () => signOut()),
    vscode.commands.registerCommand('leetcode.accountMenu', () => accountMenu()),
    vscode.window.onDidChangeActiveTextEditor(() => {
      void updateProblemStatus();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('leetcode.cpp')) {
        resetCompilerCache();
      }
      if (event.affectsConfiguration('leetcode.workspace.folder')) {
        provider.reset();
        void provider.loadMore();
        void updateProblemStatus();
      }
    }),
  );

  void refreshStatus();
  void provider.loadMore();
  void updateProblemStatus();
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

  const profileDir = vscode.Uri.joinPath(extensionContext.globalStorageUri, 'browser-profile');
  try {
    await vscode.workspace.fs.delete(profileDir, { recursive: true, useTrash: false });
  } catch {
    // el perfil puede no existir o estar bloqueado por el navegador
  }

  await refreshStatus();
  void vscode.window.showInformationMessage('Sesion de LeetCode cerrada.');
}

async function signIn(): Promise<void> {
  const profileDir = vscode.Uri.joinPath(extensionContext.globalStorageUri, 'browser-profile').fsPath;
  const config = vscode.workspace.getConfiguration('leetcode');
  const preference = config.get<string>('auth.browser', 'auto');
  const googleSignIn = config.get<boolean>('auth.googleSignIn', true);

  if (!findBrowser(preference)) {
    const choice = await vscode.window.showErrorMessage(
      'No encontre Chrome ni Edge instalado. Instala uno, o usa el metodo manual con la cookie.',
      'Usar metodo manual',
    );
    if (choice) {
      await signInManual();
    }
    return;
  }

  const launched = launchLogin(profileDir, { preference });
  if (!launched) {
    await signInManual();
    return;
  }

  if (googleSignIn) {
    // En segundo plano: si el boton de Google no aparece, se queda en la
    // pagina de login normal sin molestar al usuario.
    void openGoogleSignIn(profileDir)
      .then((ok) =>
        output.appendLine(
          ok
            ? '[login] abri directamente el acceso con Google'
            : '[login] no encontre el acceso con Google; usa la pagina de login',
        ),
      )
      .catch((error) => output.appendLine(`[login] ${String(error)}`));
  }

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Conectar con LeetCode',
        cancellable: true,
      },
      async (progress, token) => {
        progress.report({
          message: googleSignIn
            ? 'Continua con tu cuenta de Google en la ventana del navegador.'
            : 'Inicia sesion en la ventana del navegador (puedes usar Google).',
        });

        const session = await waitForSession(profileDir, {
          timeoutMs: 5 * 60 * 1000,
          isCancelled: () => token.isCancellationRequested,
          onTick: (message) => progress.report({ message }),
        });

        await saveSession(session.session, session.csrf);
        const user = await getUserStatus();
        if (!user.isSignedIn) {
          await clearSession();
          throw new AuthError('La sesion capturada no es valida. Intenta de nuevo.');
        }
        void vscode.window.showInformationMessage(
          `Conectado a LeetCode como ${user.username ?? 'usuario'}.`,
        );
      },
    );
  } catch (error) {
    report(error);
  } finally {
    closeBrowser(launched.pid);
  }

  await refreshStatus();
}

async function signInManual(): Promise<void> {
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
  .ok { border-left: 3px solid var(--vscode-testing-iconPassed); }
</style>
</head>
<body>
  <h1>Conectar tu cuenta de LeetCode</h1>

  <h2>Metodo recomendado</h2>
  <ol>
    <li>Ejecuta <strong>LeetCode: Iniciar sesion</strong>.</li>
    <li>Se abre una ventana de <strong>Google Chrome</strong> (o Edge si no tienes Chrome) con un
        perfil propio de la extension.</li>
    <li>La extension salta sola al boton <strong>Continuar con Google</strong>. Elige tu cuenta:
        es un navegador de verdad, no un webview, asi que Google no lo bloquea.</li>
    <li>La extension detecta la sesion sola y cierra la ventana.</li>
  </ol>

  <div class="note ok">
    La proxima vez el perfil ya estara autenticado: si la sesion caduca, el mismo comando la
    renueva sin que escribas nada. Puedes cambiar de navegador o desactivar el salto directo a
    Google en los ajustes <code>leetcode.auth.browser</code> y
    <code>leetcode.auth.googleSignIn</code>.
  </div>

  <h2>Por que no hay un boton "Sign in with Google" directo</h2>
  <p>LeetCode no expone OAuth a terceros: no existe un <code>client_id</code> ni un
     <code>redirect_uri</code> que una extension pueda usar. Su login con Google es interno.
     Lo que si se puede es delegar el login al navegador real y leer la sesion resultante, que
     es exactamente lo que hace el metodo recomendado.</p>

  <h2>Metodo manual (alternativa)</h2>
  <ol>
    <li>Inicia sesion en <code>https://leetcode.com</code> en tu navegador habitual.</li>
    <li><code>F12</code> &rarr; <strong>Application</strong> &rarr; <strong>Cookies</strong>
        &rarr; <code>https://leetcode.com</code>.</li>
    <li>Copia el valor de <code>LEETCODE_SESSION</code>.</li>
    <li>Ejecuta <strong>LeetCode: Iniciar sesion (metodo manual)</strong> y pegalo.</li>
  </ol>

  <h2>Privacidad</h2>
  <p>El token se guarda en el almacen seguro de VS Code (<code>SecretStorage</code>), nunca en
     <code>settings.json</code> ni en el repositorio. El perfil del navegador vive en el
     almacenamiento global de la extension y solo se usa para LeetCode. Puedes borrarlo con
     <strong>LeetCode: Cerrar sesion</strong>.</p>
</body>
</html>`;
}

async function openProblem(slug?: string): Promise<void> {
  try {
    const target = slug ?? (await pickProblemSlug());
    if (!target) {
      return;
    }

    const question = await getQuestion(target);
    const { uri } = await ensureSolution(question);

    setCurrent({ slug: target, solutionUri: uri });
    await vscode.window.showTextDocument(uri, { preview: false, viewColumn: solutionColumn() });
    await StatementPanel.show(question);
    void updateProblemStatus();
  } catch (error) {
    report(error);
  }
}

async function openFile(arg?: unknown): Promise<void> {
  const ref = await resolveProblem(arg);
  if (!ref) {
    promptNoProblem();
    return;
  }

  await vscode.window.showTextDocument(ref.solutionUri, {
    preview: false,
    viewColumn: solutionColumn(),
  });
  setCurrent(ref);
  void updateProblemStatus();
}

/**
 * Columna donde vive el codigo. Si el usuario tiene el enunciado enfocado,
 * abrir el archivo ahi lo escondería detras del webview.
 */
function solutionColumn(): vscode.ViewColumn {
  for (const editor of vscode.window.visibleTextEditors) {
    if (problemRefFromUri(editor.document.uri)) {
      return editor.viewColumn ?? vscode.ViewColumn.One;
    }
  }
  return vscode.ViewColumn.One;
}

async function openStatement(arg?: unknown): Promise<void> {
  const slug = asSlug(arg) ?? (await resolveSlug()) ?? (await pickProblemSlug());
  if (!slug) {
    return;
  }

  try {
    const question = await getQuestion(slug);
    await StatementPanel.show(question);
    void updateProblemStatus();
  } catch (error) {
    report(error);
  }
}

async function searchProblems(): Promise<void> {
  const slug = await pickProblemSlug();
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
  role?: 'problem' | 'empty';
  slug?: string;
}

/** Resuelve el slug sin tocar el disco. */
async function resolveSlug(arg?: unknown): Promise<string | undefined> {
  // Un argumento explicito manda: si no identifica una solucion, no adivinamos
  // con el problema actual (evita ejecutar el problema equivocado).
  if (arg !== undefined) {
    return asSlug(arg);
  }

  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const ref = problemRefFromUri(editor.document.uri);
    if (ref) {
      return ref.slug;
    }
  }

  if (currentSlug) {
    return currentSlug;
  }

  for (const visible of vscode.window.visibleTextEditors) {
    const ref = problemRefFromUri(visible.document.uri);
    if (ref) {
      return ref.slug;
    }
  }

  const single = await findSingleSolution();
  return single?.slug;
}

async function resolveProblem(arg?: unknown): Promise<ProblemRef | undefined> {
  const slug = await resolveSlug(arg);
  if (!slug) {
    return undefined;
  }

  const question = await getQuestion(slug);
  const { uri } = await ensureSolution(question);
  const ref = { slug, solutionUri: uri };
  setCurrent(ref);
  return ref;
}

async function requireProblem(arg?: unknown): Promise<ProblemRef | undefined> {
  const ref = await resolveProblem(arg);
  if (ref) {
    return ref;
  }

  const choice = await vscode.window.showWarningMessage(
    'No hay un problema de LeetCode abierto.',
    'Buscar problema...',
  );
  if (!choice) {
    return undefined;
  }

  const slug = await pickProblemSlug();
  if (!slug) {
    return undefined;
  }

  const question = await getQuestion(slug);
  const { uri } = await ensureSolution(question);
  await vscode.window.showTextDocument(uri, { preview: false });
  const next = { slug, solutionUri: uri };
  setCurrent(next);
  void updateProblemStatus();
  return next;
}

function promptNoProblem(): void {
  void vscode.window
    .showWarningMessage('No hay un problema de LeetCode abierto.', 'Buscar problema...')
    .then((choice) => {
      if (choice) {
        void openProblem();
      }
    });
}

function setCurrent(ref: ProblemRef): void {
  currentSlug = ref.slug;
  void extensionContext.workspaceState.update(CURRENT_PROBLEM_KEY, { slug: ref.slug });
}

async function updateProblemStatus(): Promise<void> {
  const slug = await resolveSlug();
  if (!slug) {
    problemStatus.hide();
    return;
  }

  try {
    const question = await getQuestion(slug);
    problemStatus.text = `$(book) ${question.questionFrontendId}. ${question.title}`;
    problemStatus.tooltip = `${question.title} · ${difficultyFromApi(
      question.difficulty,
    )}\nClick para ver el enunciado`;
    problemStatus.show();
  } catch {
    problemStatus.hide();
  }
}

function logFilters(): void {
  const tags = storedFilters.tags?.length ? ` temas=[${storedFilters.tags.join(', ')}]` : '';
  output.appendLine(`[filtros] dificultad=${storedFilters.difficulty ?? 'cualquiera'}${tags}`);
}

async function filterProblems(): Promise<void> {
  const next = await pickFilterState(storedFilters);
  if (!next) {
    return;
  }
  storedFilters = next;
  logFilters();
  await saveFilters(extensionContext, storedFilters);
  provider.setFilters(storedFilters);
}

async function clearProblemFilters(): Promise<void> {
  if (!hasFilters(storedFilters)) {
    return;
  }
  storedFilters = {};
  await saveFilters(extensionContext, storedFilters);
  provider.setFilters(storedFilters);
}

async function pickProblemSlug(): Promise<string | undefined> {
  return showProblemPicker();
}

function showProblemPicker(): Promise<string | undefined> {
  const quickPick = vscode.window.createQuickPick<ProblemQuickItem>();
  quickPick.placeholder = 'Busca un problema por título o número';
  quickPick.matchOnDescription = true;
  // Sin esto, abrir el selector de dificultad o de temas cerraria el buscador.
  quickPick.ignoreFocusOut = true;
  quickPick.busy = true;

  const buttons = {
    difficulty: {
      iconPath: new vscode.ThemeIcon('symbol-color'),
      tooltip: 'Filtrar por dificultad',
    },
    tags: { iconPath: new vscode.ThemeIcon('tag'), tooltip: 'Filtrar por temas' },
    clear: { iconPath: new vscode.ThemeIcon('clear-all'), tooltip: 'Limpiar filtros' },
  } satisfies Record<string, vscode.QuickInputButton>;

  const refreshHeader = (): void => {
    quickPick.title = hasFilters(storedFilters)
      ? `Problemas — ${describeFilters(storedFilters)}`
      : 'Problemas';
    quickPick.buttons = [
      buttons.difficulty,
      buttons.tags,
      ...(hasFilters(storedFilters) ? [buttons.clear] : []),
    ];
  };
  refreshHeader();

  let sequence = 0;
  let timer: NodeJS.Timeout | undefined;
  let nestedPicker = false;
  let hiddenWhileNested = false;

  const load = async (search: string): Promise<void> => {
    const current = ++sequence;
    try {
      const page = await listProblems(0, 50, {
        ...storedFilters,
        search: search.trim() || undefined,
      });
      if (current !== sequence) {
        return;
      }

      const items: ProblemQuickItem[] = [];
      for (const problem of page.questions) {
        items.push({
          label: `${problem.frontendQuestionId}. ${problem.title}`,
          description: `${difficultyFromApi(problem.difficulty)} · ${problem.acRate.toFixed(1)}%`,
          detail: problem.topicTags.map((tag) => tag.name).join(' · '),
          role: 'problem',
          slug: problem.titleSlug,
        });
      }
      if (page.questions.length === 0) {
        items.push({
          label: 'Sin resultados',
          description: 'Prueba con otros filtros o términos',
          iconPath: new vscode.ThemeIcon('info'),
          role: 'empty',
        });
      }

      quickPick.items = items;
      const firstProblem = items.find((item) => item.role === 'problem');
      quickPick.activeItems = firstProblem ? [firstProblem] : [];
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
    let settled = false;
    const finish = (value: string | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      quickPick.dispose();
      resolve(value);
    };

    quickPick.onDidTriggerButton(async (button) => {
      if (nestedPicker) {
        return;
      }
      nestedPicker = true;
      quickPick.busy = true;

      try {
        let next: FilterState | undefined;

        if (button === buttons.difficulty) {
          const picked = await pickDifficulty(storedFilters.difficulty);
          if (picked === undefined) {
            return;
          }
          next = { ...storedFilters };
          if (picked === 'ANY') {
            delete next.difficulty;
          } else {
            next.difficulty = picked;
          }
        } else if (button === buttons.tags) {
          const tags = await pickTags(storedFilters.tags ?? []);
          if (tags === undefined) {
            return;
          }
          next = { ...storedFilters };
          if (tags.length) {
            next.tags = tags;
          } else {
            delete next.tags;
          }
        } else if (button === buttons.clear) {
          next = {};
        } else {
          return;
        }

        storedFilters = next;
        logFilters();
        await saveFilters(extensionContext, storedFilters);
        provider.setFilters(storedFilters);
        refreshHeader();
        await load(quickPick.value);
      } catch (error) {
        report(error);
      } finally {
        nestedPicker = false;
        quickPick.busy = false;
        if (!settled && hiddenWhileNested) {
          hiddenWhileNested = false;
          quickPick.show();
        }
      }
    });

    quickPick.onDidAccept(() => {
      const item = quickPick.selectedItems[0];
      if (item?.role === 'problem' && item.slug) {
        finish(item.slug);
      }
    });
    quickPick.onDidHide(() => {
      if (nestedPicker) {
        // El selector anidado tomo el foco: no cerramos el buscador.
        hiddenWhileNested = true;
        return;
      }
      finish(undefined);
    });

    quickPick.show();
    void load('');
  });
}

function asSlug(arg: unknown): string | undefined {
  if (typeof arg === 'string' && arg.trim()) {
    return arg.trim();
  }
  if (arg instanceof vscode.Uri) {
    return problemRefFromUri(arg)?.slug;
  }
  if (arg && typeof arg === 'object') {
    const record = arg as { slug?: unknown; problem?: { titleSlug?: unknown } };
    if (typeof record.slug === 'string') {
      return record.slug;
    }
    // Por si el menu de contexto entrega el nodo del arbol y no el TreeItem.
    if (typeof record.problem?.titleSlug === 'string') {
      return record.problem.titleSlug;
    }
  }
  return undefined;
}

async function currentCode(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
  if (open) {
    return open.getText();
  }
  const document = await vscode.workspace.openTextDocument(uri);
  return document.getText();
}

async function runLocalCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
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

    const total = execution.cases.length;
    const passed = execution.cases.filter((item) => item.passed).length;
    const unchecked = execution.cases.filter(
      (item) => item.kind === 'custom' && item.expected === undefined,
    ).length;
    output.clear();
    for (const item of execution.cases) {
      const status =
        item.kind === 'custom' && item.expected === undefined
          ? 'SIN EXPECTATIVA'
          : item.passed
            ? 'OK'
            : 'FALLO';
      output.appendLine(`${item.label}: ${status}`);
      if (item.detail) {
        output.appendLine(item.detail);
      }
      output.appendLine('');
    }
    output.show(true);

    void vscode.window.showInformationMessage(
      `Local: ${passed}/${total} casos correctos${
        unchecked ? ` (${unchecked} sin salida esperada)` : ''
      }.`,
    );
  } catch (error) {
    report(error);
  }
}

interface DebugCaseItem extends vscode.QuickPickItem {
  index?: number;
  all?: boolean;
}

async function pickDebugCase(
  question: Question,
  ref: ProblemRef,
): Promise<DebugCaseSelection | undefined> {
  const cases = await listDebugCases(question, ref.solutionUri);
  if (cases.count <= 1) {
    return 0;
  }

  const items: DebugCaseItem[] = Array.from({ length: cases.count }, (_, index) => ({
    label: cases.labels[index] ?? `Caso ${index + 1}`,
    description: (cases.previews[index] ?? '').slice(0, 80),
    index,
  }));
  items.push({
    label: 'Todos los casos',
    description: 'Recorre los ejemplos y tus tests en la misma sesión',
    all: true,
  });

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: '¿Qué ejemplo quieres depurar?',
    matchOnDescription: true,
  });
  if (!picked) {
    return undefined;
  }
  return picked.all ? 'all' : picked.index ?? 0;
}

async function ensureCppTools(): Promise<boolean> {
  if (vscode.extensions.getExtension('ms-vscode.cpptools')) {
    return true;
  }

  const choice = await vscode.window.showWarningMessage(
    'Para depurar C++ hace falta la extensión C/C++ de Microsoft.',
    'Instalar',
    'Ver en el Marketplace',
  );
  if (choice === 'Instalar') {
    await vscode.commands.executeCommand(
      'workbench.extensions.installExtension',
      'ms-vscode.cpptools',
    );
    void vscode.window.showInformationMessage(
      'Cuando termine la instalación, vuelve a lanzar "LeetCode: Depurar localmente".',
    );
  } else if (choice === 'Ver en el Marketplace') {
    void vscode.env.openExternal(
      vscode.Uri.parse('https://marketplace.visualstudio.com/items?itemName=ms-vscode.cpptools'),
    );
  }
  return false;
}

async function debugLocalCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
  if (!ref) {
    return;
  }

  try {
    const question = await getQuestion(ref.slug);

    if (!(await ensureCppTools())) {
      return;
    }

    const selection = await pickDebugCase(question, ref);
    if (selection === undefined) {
      return;
    }

    const session = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Compilando para depurar...' },
      () =>
        prepareDebug(question, ref.solutionUri, selection, {
          extensionUri: extensionContext.extensionUri,
          storageUri: extensionContext.globalStorageUri,
        }),
    );

    const folder = vscode.workspace.getWorkspaceFolder(ref.solutionUri);
    const started = await vscode.debug.startDebugging(folder, session.config);
    if (!started) {
      void vscode.window.showErrorMessage(
        'No se pudo iniciar el depurador. Comprueba que la extensión C/C++ está instalada y habilitada.',
      );
      return;
    }

    output.appendLine(`[debug] ${ref.slug}: ${session.config.name}`);
    watchDebugSession(session);
  } catch (error) {
    if (error instanceof CompileError) {
      output.clear();
      output.appendLine(error.output);
      output.show(true);
      void vscode.window.showErrorMessage('La compilacion fallo. Revisa el panel "LeetCode".');
      return;
    }
    report(error);
  }
}

/**
 * Al cerrar la sesion, el programa ya dejo su salida en results.jsonl.
 * Volcarla ayuda cuando se depuran "Todos los ejemplos" de una tirada.
 */
function watchDebugSession(session: DebugSessionInfo): void {
  const disposable = vscode.debug.onDidTerminateDebugSession(async (ended) => {
    if (ended.type !== 'cppdbg' || ended.name !== session.name) {
      return;
    }
    disposable.dispose();

    const results = await readDebugResults(session.resultsPath);
    if (results.length === 0) {
      return;
    }

    output.appendLine('');
    output.appendLine(`[debug] ${session.name}`);
    for (const result of results) {
      const index = session.caseIndex === 'all' ? result.index : session.caseIndex;
      const label = session.labels[index] ?? `Caso ${index + 1}`;
      output.appendLine(`${label}: ${result.error ? `excepción: ${result.error}` : result.actual}`);
    }
    output.show(true);
  });
  extensionContext.subscriptions.push(disposable);
}

function paramPlaceholder(type: string): string {
  switch (normalizeTypeName(type)) {
    case 'integer':
    case 'long':
      return '1';
    case 'double':
      return '1.5';
    case 'boolean':
      return 'true';
    case 'string':
      return 'abc';
    case 'character':
      return 'a';
    case 'integer[]':
      return '[1,2,3]';
    case 'integer[][]':
      return '[[1,2],[3,4]]';
    case 'string[]':
      return '["a","b"]';
    case 'string[][]':
      return '[["a"],["b"]]';
    case 'character[]':
      return '["a","b"]';
    case 'character[][]':
      return '[["a"],["b"]]';
    case 'double[]':
      return '[1.5,2.5]';
    case 'double[][]':
      return '[[1.5],[2.5]]';
    case 'boolean[]':
      return '[true,false]';
    case 'ListNode':
      return '[1,2,3]';
    case 'ListNode[]':
      return '[[1,2],[3,4]]';
    case 'TreeNode':
      return '[1,null,2,3]';
    case 'TreeNode[]':
      return '[[1,null,2],[3,4]]';
    default:
      return 'valor JSON';
  }
}

function isTextType(type: string): boolean {
  const normalized = normalizeTypeName(type);
  return normalized === 'string' || normalized === 'character';
}

/**
 * Los parametros de texto se aceptan con o sin comillas: escribir `()` debe
 * guardarse como la cadena `()`, no fallar como JSON.
 */
function parseParamValue(raw: string, type: string): unknown {
  const text = raw.trim();
  if (!text) {
    throw new Error('Escribe un valor.');
  }

  if (isTextType(type)) {
    if (text.startsWith('"') && text.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed === 'string') {
          return parsed;
        }
      } catch {
        // se usa el texto tal cual
      }
    }
    return text;
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`No es JSON valido para ${type}. Ejemplo: ${paramPlaceholder(type)}`);
  }
}

function parseExpectedValue(raw: string, returnType: string): unknown {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {
    if (isTextType(returnType)) {
      return text;
    }
    throw new Error(`La salida esperada debe ser JSON. Ejemplo: ${paramPlaceholder(returnType)}`);
  }
}

async function addTestCaseCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
  if (!ref) {
    return;
  }

  try {
    const question = await getQuestion(ref.slug);
    const meta = parseMetaData(question);
    if (meta.classname) {
      void vscode.window.showInformationMessage(
        'Los problemas de diseno aun no tienen runner local; usa "Ejecutar en LeetCode".',
      );
      return;
    }
    if (!meta.name || !Array.isArray(meta.params)) {
      void vscode.window.showErrorMessage(
        'Este problema no expone la firma de la funcion; no puedo validar tests propios.',
      );
      return;
    }

    const input: unknown[] = [];
    for (let i = 0; i < meta.params.length; i++) {
      const param = meta.params[i];
      const raw = await vscode.window.showInputBox({
        title: `Nuevo test · ${param.name} (${param.type})`,
        prompt: `Valor ${i + 1} de ${meta.params.length} para ${meta.name}()`,
        placeHolder: paramPlaceholder(param.type),
        ignoreFocusOut: true,
        validateInput: (value) => {
          try {
            parseParamValue(value, param.type);
            return undefined;
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        },
      });
      if (raw === undefined) {
        return;
      }
      input.push(parseParamValue(raw, param.type));
    }

    const returnType = meta.return?.type ?? 'void';
    const expectedRaw = await vscode.window.showInputBox({
      title: 'Salida esperada (opcional)',
      prompt: `JSON para el retorno ${returnType}: true, 42, [0,1], "abc". Vacio = solo mostrar el resultado.`,
      placeHolder: 'vacio = sin comprobar',
      ignoreFocusOut: true,
      validateInput: (value) => {
        if (!value.trim()) {
          return undefined;
        }
        try {
          parseExpectedValue(value, returnType);
          return undefined;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      },
    });
    if (expectedRaw === undefined) {
      return;
    }

    const testCase: CustomCase = { input };
    if (expectedRaw.trim()) {
      testCase.expected = parseExpectedValue(expectedRaw, returnType);
    }
    validateCustomCase(meta, testCase);

    const cases = await addCustomTest(ref.solutionUri, testCase);
    const choice = await vscode.window.showInformationMessage(
      `Test ${cases.length} añadido a tests.json.`,
      'Probar local',
      'Editar tests.json',
    );
    if (choice === 'Probar local') {
      void vscode.commands.executeCommand('leetcode.runLocal', ref.slug);
    } else if (choice === 'Editar tests.json') {
      void vscode.commands.executeCommand('leetcode.editTestCases', ref.slug);
    }
  } catch (error) {
    report(error);
  }
}

async function editTestCasesCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
  if (!ref) {
    return;
  }

  try {
    const uri = await ensureCustomTestsFile(ref.solutionUri);
    await vscode.window.showTextDocument(uri, {
      preview: false,
      viewColumn: solutionColumn(),
    });
  } catch (error) {
    report(error);
  }
}

interface TestCaseQuickItem extends vscode.QuickPickItem {
  index: number;
}

async function removeTestCaseCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
  if (!ref) {
    return;
  }

  try {
    const cases = await readCustomTests(ref.solutionUri);
    if (cases.length === 0) {
      void vscode.window.showInformationMessage('Este problema no tiene tests propios.');
      return;
    }

    const items: TestCaseQuickItem[] = cases.map((testCase, index) => ({
      label: `Test ${index + 1}`,
      description: formatCustomCase(testCase).slice(0, 100),
      index,
    }));
    const picked = await vscode.window.showQuickPick(items, {
      title: 'Quitar caso de prueba',
      placeHolder: 'Elige el test que quieres borrar',
    });
    if (!picked) {
      return;
    }

    await removeCustomTest(ref.solutionUri, picked.index);
    void vscode.window.showInformationMessage(`Test ${picked.index + 1} eliminado.`);
  } catch (error) {
    report(error);
  }
}

async function runRemoteCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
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
    showJudgeResult(`${question.questionFrontendId}. ${question.title}`, result, 'run');
  } catch (error) {
    report(error);
  }
}

async function submitCommand(arg?: unknown): Promise<void> {
  const ref = await requireProblem(arg);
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
    showJudgeResult(`${question.questionFrontendId}. ${question.title}`, result, 'submit');
  } catch (error) {
    report(error);
  }
}
