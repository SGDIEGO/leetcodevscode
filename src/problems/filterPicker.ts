import * as vscode from 'vscode';
import type { Difficulty, FilterState } from '../api/types';
import { getTopicTags } from '../api/tags';
import { difficultyLabel, hasFilters } from './filters';

type FilterAction = 'difficulty' | 'tags' | 'clear';

interface MenuItem extends vscode.QuickPickItem {
  action: FilterAction;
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

/**
 * Menu de acciones. Se cierra y libera antes de abrir el selector elegido:
 * con dos QuickPick vivos a la vez, el segundo puede no aparecer segun la
 * version del editor.
 */
function pickFilterAction(current: FilterState): Promise<FilterAction | undefined> {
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

  return new Promise<FilterAction | undefined>((resolve) => {
    let settled = false;
    const finish = (value: FilterAction | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      menu.dispose();
      resolve(value);
    };

    menu.onDidAccept(() => {
      const item = menu.selectedItems[0];
      if (item) {
        finish(item.action);
      }
    });
    menu.onDidHide(() => finish(undefined));

    menu.show();
  });
}

export async function pickFilterState(current: FilterState): Promise<FilterState | undefined> {
  const action = await pickFilterAction(current);
  if (!action) {
    return undefined;
  }

  if (action === 'clear') {
    return {};
  }

  if (action === 'difficulty') {
    const picked = await pickDifficulty(current.difficulty);
    if (picked === undefined) {
      return undefined;
    }
    const next: FilterState = { ...current };
    if (picked === 'ANY') {
      delete next.difficulty;
    } else {
      next.difficulty = picked;
    }
    return next;
  }

  const tags = await pickTags(current.tags ?? []);
  if (tags === undefined) {
    return undefined;
  }
  const next: FilterState = { ...current };
  if (tags.length) {
    next.tags = tags;
  } else {
    delete next.tags;
  }
  return next;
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

/**
 * Selector multiple de temas.
 *
 * En un QuickPick multiple, Enter devuelve solo las filas marcadas con el
 * checkbox; si la persona escribe un tema y pulsa Enter sin marcarlo, VS Code
 * devuelve [] y el filtro parecia "no hacer nada". Cuando no hay ninguna
 * marca, tomamos la fila resaltada: escribir + Enter filtra por ese tema.
 */
export function pickTags(selected: string[]): Promise<string[] | undefined> {
  return new Promise<string[] | undefined>((resolve) => {
    void (async () => {
      const catalog = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: 'Cargando temas de LeetCode...' },
        () => getTopicTags(),
      );

      if (catalog.length === 0) {
        void vscode.window.showWarningMessage(
          'No pude cargar el catalogo de temas. Revisa la conexion e intentalo de nuevo.',
        );
        resolve(undefined);
        return;
      }

      const chosen = new Set(selected);
      const items: TagItem[] = catalog.map((tag) => ({
        label: tag.name,
        description: `${tag.count} problemas`,
        detail: tag.slug,
        picked: chosen.has(tag.slug),
        slug: tag.slug,
      }));

      const picker = vscode.window.createQuickPick<TagItem>();
      picker.title = `Temas (${catalog.length})`;
      picker.placeholder =
        'Marca con el checkbox o escribe y pulsa Enter. Varios temas se combinan (AND)';
      picker.canSelectMany = true;
      picker.matchOnDescription = true;
      picker.matchOnDetail = true;
      picker.ignoreFocusOut = true;
      picker.items = items;
      picker.selectedItems = items.filter((item) => item.picked);

      let settled = false;
      const finish = (value: string[] | undefined): void => {
        if (settled) {
          return;
        }
        settled = true;
        picker.dispose();
        resolve(value);
      };

      picker.onDidAccept(() => {
        const picked = picker.selectedItems.length
          ? picker.selectedItems
          : picker.activeItems.slice(0, 1);
        finish(picked.map((item) => item.slug));
      });
      picker.onDidHide(() => finish(undefined));

      picker.show();
    })();
  });
}
