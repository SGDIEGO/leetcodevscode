import * as vscode from 'vscode';
import { getQuestion } from '../api/graphql';
import type { Question } from '../api/types';

const SOLUTION_NAME = 'solution.cpp';

export function workspaceRoot(): vscode.Uri | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

export function solutionsDir(): vscode.Uri | undefined {
  const root = workspaceRoot();
  if (!root) {
    return undefined;
  }
  const folder = vscode.workspace.getConfiguration('leetcode').get<string>('workspace.folder', 'leetcode');
  return vscode.Uri.joinPath(root, folder);
}

export function problemFolderName(question: Question): string {
  // Numero visible (1201), no el interno (1307): es el que ve el usuario.
  const id = question.questionFrontendId.padStart(4, '0');
  return `${id}-${question.titleSlug}`;
}

/** Version anterior a la correccion: usaba el ID interno. */
function legacyFolderName(question: Question): string | undefined {
  if (question.questionId === question.questionFrontendId) {
    return undefined;
  }
  return `${question.questionId.padStart(4, '0')}-${question.titleSlug}`;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/**
 * Devuelve la carpeta de la solucion, migrando la antigua (ID interno) a la
 * nueva (ID visible) la primera vez que se abre el problema.
 */
async function resolveProblemDir(question: Question): Promise<vscode.Uri> {
  const dir = problemDir(question);
  if (await exists(dir)) {
    return dir;
  }

  const legacy = legacyFolderName(question);
  const base = solutionsDir();
  if (!legacy || !base) {
    return dir;
  }

  const legacyDir = vscode.Uri.joinPath(base, legacy);
  if (!(await exists(legacyDir))) {
    return dir;
  }

  try {
    await vscode.workspace.fs.rename(legacyDir, dir, { overwrite: false });
    return dir;
  } catch {
    // Archivo abierto con cambios, permisos, etc.: mejor no romper nada y
    // seguir trabajando en la carpeta antigua.
    return legacyDir;
  }
}

export function problemDir(question: Question): vscode.Uri {
  const base = solutionsDir();
  if (!base) {
    throw new Error('Abre una carpeta antes de resolver problemas.');
  }
  return vscode.Uri.joinPath(base, problemFolderName(question));
}

const FALLBACK_SNIPPET = `#include <bits/stdc++.h>
using namespace std;

class Solution {
public:
    
};
`;

export function solutionUri(question: Question): vscode.Uri {
  return vscode.Uri.joinPath(problemDir(question), SOLUTION_NAME);
}

export async function ensureSolution(
  question: Question,
): Promise<{ uri: vscode.Uri; created: boolean }> {
  const dir = await resolveProblemDir(question);
  const uri = vscode.Uri.joinPath(dir, SOLUTION_NAME);

  try {
    await vscode.workspace.fs.stat(uri);
    return { uri, created: false };
  } catch {
    // no existe: la creamos
  }

  const snippet =
    question.codeSnippets.find((s) => s.langSlug === 'cpp')?.code ?? FALLBACK_SNIPPET;

  await vscode.workspace.fs.createDirectory(dir);
  await vscode.workspace.fs.writeFile(uri, Buffer.from(snippet, 'utf8'));
  return { uri, created: true };
}

const PROBLEM_PATH = /(?:^|[\\/])(\d+)-([a-z0-9-]+)[\\/]solution\.cpp$/i;

export function slugFromPath(fsPath: string): string | undefined {
  const match = PROBLEM_PATH.exec(fsPath);
  return match ? match[2] : undefined;
}

export interface ProblemRef {
  slug: string;
  solutionUri: vscode.Uri;
}

export function problemRefFromUri(uri: vscode.Uri): ProblemRef | undefined {
  const slug = slugFromPath(uri.fsPath);
  return slug ? { slug, solutionUri: uri } : undefined;
}

export async function activeProblem(): Promise<ProblemRef | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const ref = problemRefFromUri(editor.document.uri);
    if (ref) {
      return ref;
    }
  }
  return undefined;
}

/**
 * Ultimo recurso antes de preguntar: si el workspace solo tiene una solucion,
 * es casi seguro la que el usuario quiere usar.
 */
export async function findSingleSolution(): Promise<ProblemRef | undefined> {
  const base = solutionsDir();
  if (!base) {
    return undefined;
  }
  const files = await vscode.workspace.findFiles(
    new vscode.RelativePattern(base, '**/solution.cpp'),
  );
  if (files.length !== 1) {
    return undefined;
  }
  return problemRefFromUri(files[0]);
}

export async function loadProblem(slug: string): Promise<Question> {
  return getQuestion(slug);
}
