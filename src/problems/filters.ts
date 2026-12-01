import type * as vscode from 'vscode';
import type { Difficulty, FilterState } from '../api/types';

const STORAGE_KEY = 'leetcode.problemFilters';

function normalize(value: unknown): FilterState {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const record = value as Record<string, unknown>;
  const filters: FilterState = {};

  if (record.difficulty === 'EASY' || record.difficulty === 'MEDIUM' || record.difficulty === 'HARD') {
    filters.difficulty = record.difficulty;
  }
  if (Array.isArray(record.tags)) {
    const tags = record.tags.filter((tag): tag is string => typeof tag === 'string');
    if (tags.length) {
      filters.tags = tags;
    }
  }

  return filters;
}

export function loadFilters(context: vscode.ExtensionContext): FilterState {
  return normalize(context.workspaceState.get(STORAGE_KEY));
}

export async function saveFilters(
  context: vscode.ExtensionContext,
  filters: FilterState,
): Promise<void> {
  const value: FilterState = {};
  if (filters.difficulty) {
    value.difficulty = filters.difficulty;
  }
  if (filters.tags?.length) {
    value.tags = [...filters.tags];
  }
  await context.workspaceState.update(STORAGE_KEY, value);
}

export function hasFilters(filters: FilterState): boolean {
  return Boolean(filters.difficulty || filters.tags?.length);
}

export function sameFilters(a: FilterState, b: FilterState): boolean {
  const tagsA = a.tags ?? [];
  const tagsB = b.tags ?? [];
  return (
    a.difficulty === b.difficulty &&
    tagsA.length === tagsB.length &&
    tagsA.every((tag) => tagsB.includes(tag))
  );
}

export function difficultyLabel(difficulty?: Difficulty): string {
  switch (difficulty) {
    case 'EASY':
      return 'Fácil';
    case 'MEDIUM':
      return 'Media';
    case 'HARD':
      return 'Difícil';
    default:
      return 'Todas';
  }
}

/** La API devuelve "Easy", "Medium" o "Hard". */
export function difficultyFromApi(value: string): string {
  switch (value.toLowerCase()) {
    case 'easy':
      return 'Fácil';
    case 'medium':
      return 'Media';
    case 'hard':
      return 'Difícil';
    default:
      return value;
  }
}

export function describeFilters(filters: FilterState): string {
  const parts: string[] = [];
  if (filters.difficulty) {
    parts.push(difficultyLabel(filters.difficulty));
  }
  if (filters.tags?.length) {
    parts.push(filters.tags.length === 1 ? '1 tema' : `${filters.tags.length} temas`);
  }
  return parts.length ? parts.join(' · ') : 'Sin filtros';
}
