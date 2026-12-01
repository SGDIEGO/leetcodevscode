import * as vscode from 'vscode';
import { getDailyChallenge, listProblems } from '../api/graphql';
import type { FilterState, ProblemSummary } from '../api/types';
import { describeFilters, hasFilters, sameFilters } from './filters';

export type ProblemNode =
  | { kind: 'filters' }
  | { kind: 'daily' }
  | { kind: 'search' }
  | { kind: 'more' }
  | { kind: 'empty' }
  | { kind: 'error'; message: string }
  | { kind: 'problem'; problem: ProblemSummary };

interface ProblemTreeItem extends vscode.TreeItem {
  /** El comando "Ver enunciado" del menu de contexto recibe este TreeItem. */
  slug?: string;
}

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
  private loadedOnce = false;
  private error: string | undefined;
  private filters: FilterState;
  /** Cambia al resetear; descarta respuestas de peticiones ya obsoletas. */
  private generation = 0;

  constructor(filters: FilterState = {}) {
    this.filters = { ...filters };
  }

  currentFilters(): FilterState {
    return { ...this.filters };
  }

  setFilters(filters: FilterState): void {
    if (sameFilters(this.filters, filters)) {
      return;
    }
    this.filters = { ...filters };
    this.reset();
    void this.loadMore();
  }

  getChildren(node?: ProblemNode): ProblemNode[] {
    if (node) {
      return [];
    }

    const nodes: ProblemNode[] = [{ kind: 'filters' }, { kind: 'daily' }, { kind: 'search' }];
    for (const problem of this.loaded) {
      nodes.push({ kind: 'problem', problem });
    }

    if (this.error && this.loaded.length === 0) {
      nodes.push({ kind: 'error', message: this.error });
    } else if (this.loadedOnce && this.loaded.length === 0 && this.total === 0) {
      nodes.push({ kind: 'empty' });
    } else if (this.loaded.length < this.total) {
      nodes.push({ kind: 'more' });
    }

    return nodes;
  }

  getTreeItem(node: ProblemNode): vscode.TreeItem {
    switch (node.kind) {
      case 'filters': {
        const active = hasFilters(this.filters);
        const item = new vscode.TreeItem(
          active ? `Filtros: ${describeFilters(this.filters)}` : 'Filtros: sin filtros',
          vscode.TreeItemCollapsibleState.None,
        );
        item.iconPath = new vscode.ThemeIcon('filter');
        item.description = active ? 'cambiar' : 'dificultad y temas';
        item.tooltip = active
          ? `Filtros activos: ${describeFilters(this.filters)}\nClick para cambiarlos.`
          : 'Filtra la lista por dificultad y temas.';
        item.contextValue = active ? 'leetcode.filters.active' : 'leetcode.filters';
        item.command = { command: 'leetcode.filterProblems', title: 'Filtrar problemas' };
        return item;
      }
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
      case 'empty': {
        const item = new vscode.TreeItem(
          'Sin problemas con estos filtros',
          vscode.TreeItemCollapsibleState.None,
        );
        item.iconPath = new vscode.ThemeIcon('info');
        item.description = 'limpiar filtros';
        item.command = {
          command: 'leetcode.clearProblemFilters',
          title: 'Limpiar filtros',
        };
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
        ) as ProblemTreeItem;
        item.slug = problem.titleSlug;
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
    this.reset();
    await this.loadMore();
  }

  async loadMore(): Promise<void> {
    if (this.loading) {
      return;
    }
    const generation = this.generation;
    this.loading = true;
    this.error = undefined;
    this.emitter.fire(undefined);

    try {
      const pageSize = vscode.workspace
        .getConfiguration('leetcode')
        .get<number>('problemsPageSize', 100);
      const page = await listProblems(this.loaded.length, pageSize, this.filters);
      if (generation !== this.generation) {
        return;
      }
      this.total = page.total;
      this.loaded = [...this.loaded, ...page.questions];
    } catch (error) {
      if (generation !== this.generation) {
        return;
      }
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      // Si los filtros cambiaron mientras cargaba, reset() ya dejo el estado
      // limpio y hay una peticion nueva en curso: no la pisamos.
      if (generation === this.generation) {
        this.loading = false;
        this.loadedOnce = true;
        this.emitter.fire(undefined);
      }
    }
  }

  async dailySlug(): Promise<string> {
    const daily = await getDailyChallenge();
    return daily.question.titleSlug;
  }

  reset(): void {
    this.generation += 1;
    this.loaded = [];
    this.total = 0;
    this.loadedOnce = false;
    this.error = undefined;
    // La peticion anterior queda abandonada; su respuesta se descarta por
    // generacion, asi que liberamos el flag para poder lanzar otra.
    this.loading = false;
    this.emitter.fire(undefined);
  }
}
