import * as path from 'node:path';
import * as vscode from 'vscode';
import { getQuestion } from '../api/graphql';
import { slugFromPath, workspaceRoot } from '../editor/workspace';
import { readCustomTests } from './cpp/tests';
import { executeLocal } from '../runner/local';

/**
 * Integra los ejemplos del problema en el panel Testing nativo de VS Code:
 * un TestItem por ejemplo, verde/rojo, y "Run" recompilando solo si cambio algo.
 */
export class LeetCodeTests implements vscode.Disposable {
  private readonly controller: vscode.TestController;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
  ) {
    this.controller = vscode.tests.createTestController('leetcode', 'LeetCode');

    this.controller.resolveHandler = async (item) => {
      if (!item) {
        await this.discover();
        return;
      }
      await this.resolve(item);
    };

    const profile = this.controller.createRunProfile(
      'Probar localmente',
      vscode.TestRunProfileKind.Run,
      (request, token) => this.run(request, token),
      true,
    );
    this.disposables.push(profile, this.controller);

    const watcher = vscode.workspace.createFileSystemWatcher('**/solution.cpp');
    const testsWatcher = vscode.workspace.createFileSystemWatcher('**/tests.json');
    this.disposables.push(
      watcher,
      watcher.onDidCreate((uri) => this.ensureItem(uri)),
      watcher.onDidChange((uri) => {
        const item = this.controller.items.get(uri.toString());
        if (item) {
          item.children.replace([]);
        }
      }),
      watcher.onDidDelete((uri) => {
        this.controller.items.delete(uri.toString());
      }),
      testsWatcher,
      testsWatcher.onDidCreate((uri) => this.refreshForTests(uri)),
      testsWatcher.onDidChange((uri) => this.refreshForTests(uri)),
      testsWatcher.onDidDelete((uri) => this.refreshForTests(uri)),
    );

    void this.discover();
  }

  /** Al cambiar tests.json se recarga el problema al que pertenece. */
  private refreshForTests(testsUri: vscode.Uri): void {
    const solutionUri = vscode.Uri.joinPath(
      vscode.Uri.file(path.dirname(testsUri.fsPath)),
      'solution.cpp',
    );
    const item = this.controller.items.get(solutionUri.toString());
    if (item) {
      item.children.replace([]);
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }

  private folderPattern(): vscode.RelativePattern | undefined {
    const root = workspaceRoot();
    if (!root) {
      return undefined;
    }
    const folder = vscode.workspace.getConfiguration('leetcode').get<string>('workspace.folder', 'leetcode');
    return new vscode.RelativePattern(vscode.Uri.joinPath(root, folder), '**/solution.cpp');
  }

  private labelFor(uri: vscode.Uri): string {
    const parts = uri.path.split('/');
    return parts[parts.length - 2] ?? 'problema';
  }

  private ensureItem(uri: vscode.Uri): vscode.TestItem {
    const id = uri.toString();
    const existing = this.controller.items.get(id);
    if (existing) {
      return existing;
    }
    const item = this.controller.createTestItem(id, this.labelFor(uri), uri);
    item.canResolveChildren = true;
    this.controller.items.add(item);
    return item;
  }

  private async discover(): Promise<void> {
    const pattern = this.folderPattern();
    if (!pattern) {
      return;
    }
    const files = await vscode.workspace.findFiles(pattern);
    for (const uri of files) {
      this.ensureItem(uri);
    }
  }

  private async resolve(item: vscode.TestItem): Promise<void> {
    if (!item.uri) {
      return;
    }
    const slug = slugFromPath(item.uri.fsPath);
    if (!slug) {
      item.error = 'No se pudo deducir el problema a partir de la ruta.';
      return;
    }

    try {
      const question = await getQuestion(slug);
      item.label = `${question.questionFrontendId}. ${question.title}`;
      item.description = question.difficulty;
      item.error = undefined;

      const customCases = await readCustomTests(item.uri);
      const children = [
        ...question.exampleTestcaseList.map((_, index) =>
          this.controller.createTestItem(`${item.id}#${index}`, `Ejemplo ${index + 1}`, item.uri),
        ),
        ...customCases.map((_, index) =>
          this.controller.createTestItem(`${item.id}#test${index}`, `Test ${index + 1}`, item.uri),
        ),
      ];
      item.children.replace(children);
    } catch (error) {
      item.error = error instanceof Error ? error.message : String(error);
    }
  }

  private async run(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const run = this.controller.createTestRun(request);
    const roots: vscode.TestItem[] = [];
    if (request.include) {
      roots.push(...request.include);
    } else {
      this.controller.items.forEach((item) => roots.push(item));
    }

    try {
      for (const root of roots) {
        if (token.isCancellationRequested) {
          run.skipped(root);
          continue;
        }
        if (!root.uri) {
          run.skipped(root);
          continue;
        }

        await this.resolve(root);
        const children = [...root.children].map(([, item]) => item);
        children.forEach((child) => run.started(child));

        const slug = slugFromPath(root.uri.fsPath);
        if (!slug) {
          children.forEach((child) => run.skipped(child));
          continue;
        }

        try {
          const question = await getQuestion(slug);
          const execution = await executeLocal(question, root.uri, this.context);

          if (execution.compileError) {
            const message = new vscode.TestMessage(
              `Error de compilacion:\n\n${execution.compileError}`,
            );
            children.forEach((child) => run.errored(child, message));
            this.output.appendLine(`[compilacion] ${slug}\n${execution.compileError}`);
            continue;
          }

          const stderr = execution.stderr ?? '';
          if (stderr.trim()) {
            run.appendOutput(stderr.replace(/\n/g, '\r\n'), undefined, root);
          }

          execution.cases.forEach((outcome, index) => {
            const child = children[index];
            if (!child) {
              return;
            }
            if (outcome.kind === 'custom' && outcome.expected === undefined) {
              run.appendOutput(
                `SIN EXPECTATIVA — obtenido: ${outcome.actual ?? ''}\r\n`,
                undefined,
                child,
              );
            }
            if (outcome.passed) {
              run.passed(child);
            } else {
              run.failed(child, new vscode.TestMessage(outcome.detail ?? 'Caso fallido.'));
            }
          });

          const failed = execution.cases.filter((c) => !c.passed).length;
          this.output.appendLine(
            `[local] ${slug}: ${execution.cases.length - failed}/${execution.cases.length} casos OK`,
          );
        } catch (error) {
          const message = new vscode.TestMessage(
            error instanceof Error ? error.message : String(error),
          );
          children.forEach((child) => run.errored(child, message));
        }
      }
    } finally {
      run.end();
    }
  }
}
