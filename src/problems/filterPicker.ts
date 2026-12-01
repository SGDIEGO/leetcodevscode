import * as vscode from 'vscode';
import type { Difficulty, FilterState } from '../api/types';
import { getTopicTags } from '../api/tags';
import { difficultyLabel, hasFilters } from './filters';

interface MenuItem extends vscode.QuickPickItem {
  action: 'difficulty' | 'tags' | 'clear';
}

interface DifficultyItem extends vscode.QuickPickItem {
  value: Difficulty | 'ANY';
}

interface TagItem extends vscode.QuickPickItem {
  slug: string;
}

function difficultyIcon(color?: string): vscode.ThemeIcon {
  return color
    ? new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor(color))
    : new vscode.ThemeIcon('circle-outline');
}

export async function pickFilterState(current: FilterState): Promise<FilterState | undefined> {
  const menu = vscode.window.createQuickPick<MenuItem>();
  menu.title = 'Filtros de problemas';
  menu.placeholder = 'Dificultad, temas o limpiar';
  menu.ignoreFocusOut = true;
  menu.items = [
    {
      label: `Dificultad: ${difficultyLabel(current.difficulty)}`,
      description: 'Cambiar',
      iconPath: new vscode.ThemeIcon('symbol-color'),
      action: 'difficulty',
    },
    {
      label: `Temas: ${
        current.tags?.length ? `${current.tags.length} seleccionados` : 'Todos'
      }`,
      description: 'Elegir',
      iconPath: new vscode.ThemeIcon('tag'),
      action: 'tags',
    },
    ...(hasFilters(current)
      ? [
          {
            label: 'Limpiar filtros',
            iconPath: new vscode.ThemeIcon('clear-all'),
            action: 'clear' as const,
          },
        ]
      : []),
  ];

  return new Promise<FilterState | undefined>((resolve) => {
    let settled = false;
    let goingDeeper = false;

    const finish = (value: FilterState | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      menu.dispose();
      resolve(value);
    };

    menu.onDidAccept(() => {
      const item = menu.selectedItems[0];
      if (!item) {
        return;
      }

      goingDeeper = true;
      menu.hide();

      if (item.action === 'clear') {
        finish({});
        return;
      }

      if (item.action === 'difficulty') {
        void pickDifficulty(current.difficulty).then((picked) => {
          if (picked === undefined) {
            finish(undefined);
            return;
          }
          const next: FilterState = { ...current };
          if (picked === 'ANY') {
            delete next.difficulty;
          } else {
            next.difficulty = picked;
          }
          finish(next);
        });
        return;
      }

      void pickTags(current.tags ?? []).then((tags) => {
        if (tags === undefined) {
          finish(undefined);
          return;
        }
        const next: FilterState = { ...current };
        if (tags.length) {
          next.tags = tags;
        } else {
          delete next.tags;
        }
        finish(next);
      });
    });

    menu.onDidHide(() => {
      if (!goingDeeper) {
        finish(undefined);
      }
    });

    menu.show();
  });
}

export async function pickDifficulty(
  current?: Difficulty,
): Promise<Difficulty | 'ANY' | undefined> {
  const selected = current ?? 'ANY';
  const items: DifficultyItem[] = [
    {
      label: 'Todas las dificultades',
      description: selected === 'ANY' ? 'actual' : undefined,
      iconPath: difficultyIcon(),
      value: 'ANY',
    },
    {
      label: 'Fácil',
      description: selected === 'EASY' ? 'actual' : 'Easy',
      iconPath: difficultyIcon('charts.green'),
      value: 'EASY',
    },
    {
      label: 'Media',
      description: selected === 'MEDIUM' ? 'actual' : 'Medium',
      iconPath: difficultyIcon('charts.yellow'),
      value: 'MEDIUM',
    },
    {
      label: 'Difícil',
      description: selected === 'HARD' ? 'actual' : 'Hard',
      iconPath: difficultyIcon('charts.red'),
      value: 'HARD',
    },
  ];

  const picked = await vscode.window.showQuickPick(items, {
    title: 'Dificultad',
    placeHolder: 'Elige una dificultad',
    ignoreFocusOut: true,
  });
  return picked?.value;
}

export async function pickTags(selected: string[]): Promise<string[] | undefined> {
  const catalog = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: 'Cargando temas de LeetCode...' },
    () => getTopicTags(),
  );

  if (catalog.length === 0) {
    void vscode.window.showWarningMessage(
      'No pude cargar el catalogo de temas. Revisa la conexion e intentalo de nuevo.',
    );
    return undefined;
  }

  const chosen = new Set(selected);
  const items: TagItem[] = catalog.map((tag) => ({
    label: tag.name,
    description: `${tag.count} problemas`,
    detail: tag.slug,
    picked: chosen.has(tag.slug),
    slug: tag.slug,
  }));

  const picked = await vscode.window.showQuickPick(items, {
    title: `Temas (${catalog.length})`,
    placeHolder: 'Escribe para buscar; varios temas se combinan (AND)',
    canPickMany: true,
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true,
  });

  if (!picked) {
    return undefined;
  }
  return picked.map((item) => item.slug);
}
