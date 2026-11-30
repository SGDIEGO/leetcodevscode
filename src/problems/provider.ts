import * as vscode from 'vscode';
import { getDailyChallenge, listProblems } from '../api/graphql';
import type { ProblemSummary } from '../api/types';

export type ProblemNode =
  | { kind: 'daily' }
  | { kind: 'search' }
  | { kind: 'more' }
  | { kind: 'error'; message: string }
  | { kind: 'problem'; problem: ProblemSummary };

const DIFFICULTY_ICON: Record<string, vscode.ThemeIcon> = {
  Easy: new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.green')),
  Medium: new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.yellow')),
  Hard: new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.red')),
};

export class ProblemProvider implements vscode.TreeDataProvider<ProblemNode> {
  private readonly emitter = new vscode.EventEmitter<ProblemNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  private loaded: ProblemSummary[] = [];
  private total = 0;
  private loading = false;
  private error: string | undefined;

  getChildren(node?: ProblemNode): ProblemNode[] {
    if (node) {
      return [];
    }
    const nodes: ProblemNode[] = [{ kind: 'daily' }, { kind: 'search' }];
    for (const problem of this.loaded) {
      nodes.push({ kind: 'problem', problem });
    }
    if (this.error && this.loaded.length === 0) {
      nodes.push({ kind: 'error', message: this.error });
    } else if (this.loaded.length < this.total) {
      nodes.push({ kind: 'more' });
    }
    return nodes;
  }

  getTreeItem(node: ProblemNode): vscode.TreeItem {
    switch (node.kind) {
      case 'daily': {
        const item = new vscode.TreeItem('Reto diario', vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon('calendar');
        item.command = { command: 'leetcode.dailyChallenge', title: 'Reto diario' };
        return item;
      }
      case 'search': {
        const item = new vscode.TreeItem('Buscar problema...', vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon('search');
        item.command = { command: 'leetcode.searchProblems', title: 'Buscar problema' };
        return item;
      }
      case 'more': {
        const item = new vscode.TreeItem(
          this.loading ? 'Cargando...' : 'Cargar mas...',
          vscode.TreeItemCollapsibleState.None,
        );
        item.iconPath = new vscode.ThemeIcon('ellipsis');
        item.command = { command: 'leetcode.loadMore', title: 'Cargar mas' };
        return item;
      }
      case 'error': {
        const item = new vscode.TreeItem('No se pudo cargar', vscode.TreeItemCollapsibleState.None);
        item.iconPath = new vscode.ThemeIcon('warning');
        item.tooltip = node.message;
        item.description = 'reintentar';
        item.command = { command: 'leetcode.refreshProblems', title: 'Reintentar' };
        return item;
      }
      case 'problem': {
        const { problem } = node;
        const item = new vscode.TreeItem(
          `${problem.frontendQuestionId}. ${problem.title}`,
          vscode.TreeItemCollapsibleState.None,
        );
        item.description = problem.difficulty;
        item.iconPath = DIFFICULTY_ICON[problem.difficulty];
        item.contextValue = 'leetcode.problem';
        item.tooltip = new vscode.MarkdownString(
          `**${problem.title}**\n\nDificultad: ${problem.difficulty}\n\nAceptacion: ${problem.acRate.toFixed(1)}%\n\n${
            problem.topicTags.map((tag) => tag.name).join(' · ') || 'Sin etiquetas'
          }`,
        );
        item.command = {
          command: 'leetcode.openProblem',
          title: 'Abrir problema',
          arguments: [problem.titleSlug],
        };
        return item;
      }
    }
  }

  async refresh(): Promise<void> {
    this.loaded = [];
    this.total = 0;
    this.error = undefined;
    this.emitter.fire(undefined);
    await this.loadMore();
  }

  async loadMore(): Promise<void> {
    if (this.loading) {
      return;
    }
    this.loading = true;
    this.error = undefined;
    this.emitter.fire(undefined);
    try {
      const pageSize = vscode.workspace
        .getConfiguration('leetcode')
        .get<number>('problemsPageSize', 100);
      const page = await listProblems(this.loaded.length, pageSize);
      this.total = page.total;
      this.loaded = [...this.loaded, ...page.questions];
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.loading = false;
      this.emitter.fire(undefined);
    }
  }

  async dailySlug(): Promise<string> {
    const daily = await getDailyChallenge();
    return daily.question.titleSlug;
  }

  reset(): void {
    this.loaded = [];
    this.total = 0;
    this.error = undefined;
    this.emitter.fire(undefined);
  }
}
