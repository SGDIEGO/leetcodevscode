import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Question } from '../../api/types';
import { compilerToolchain } from '../local';
import { buildHarness, parseResults, type LocalCaseResult } from './execute';
import { generateHarness, type CaseKind } from './harness';
import { readCustomTests } from './tests';
import { DEBUGGER_HINT, resolveDebugger } from './toolchain';

/**
 * El runner normal compila con -O2: las variables se optimizan y los
 * breakpoints saltan de linea. Para depurar se compila aparte, sin optimizar.
 */
export const DEBUG_FLAGS = ['-std=gnu++20', '-O0', '-g3', '-Wall'];

export type DebugCaseSelection = number | 'all';

export interface DebugCaseList {
  count: number;
  /** Argumentos de cada ejemplo, ya formateados para el quick pick. */
  previews: string[];
  /** "Ejemplo 1" o "Test 1". */
  labels: string[];
  kinds: CaseKind[];
}

export interface DebugSessionInfo {
  name: string;
  config: vscode.DebugConfiguration;
  resultsPath: string;
  caseIndex: DebugCaseSelection;
  /** Etiquetas combinadas de ejemplos y tests propios. */
  labels: string[];
}

export interface DebugOptions {
  extensionUri: vscode.Uri;
  storageUri: vscode.Uri;
}

export async function listDebugCases(
  question: Question,
  solutionUri: vscode.Uri,
): Promise<DebugCaseList> {
  const bytes = await vscode.workspace.fs.readFile(solutionUri);
  const code = Buffer.from(bytes).toString('utf8');
  const customCases = await readCustomTests(solutionUri);
  const harness = generateHarness(question, solutionUri.fsPath, code, customCases);

  let previews: string[] = [];
  try {
    const parsed = JSON.parse(harness.casesJson) as unknown[][];
    previews = parsed.map((args) => args.map(describeArg).join(', '));
  } catch {
    // Si el JSON no se puede leer, el quick pick solo mostrara "Ejemplo N".
  }

  return {
    count: harness.caseCount,
    previews,
    labels: harness.labels,
    kinds: harness.caseKinds,
  };
}

function describeArg(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * Compila la version con simbolos y devuelve la configuracion de cppdbg lista
 * para lanzar. El quick pick y el aviso de cpptools viven en la extension.
 */
export async function prepareDebug(
  question: Question,
  solutionUri: vscode.Uri,
  caseIndex: DebugCaseSelection,
  options: DebugOptions,
): Promise<DebugSessionInfo> {
  const toolchain = await compilerToolchain();
  const debuggerPath = vscode.workspace
    .getConfiguration('leetcode')
    .get<string>('cpp.debugger', '');
  const debuggerTool = await resolveDebugger(debuggerPath, toolchain.compiler);
  if (!debuggerTool) {
    throw new Error(DEBUGGER_HINT);
  }

  const artifacts = await buildHarness(question, solutionUri, {
    compiler: toolchain.compiler,
    flags: DEBUG_FLAGS,
    harnessDir: vscode.Uri.joinPath(options.extensionUri, 'lc_harness'),
    cacheDir: vscode.Uri.joinPath(options.storageUri, 'build'),
    exeName: process.platform === 'win32' ? 'debug.exe' : 'debug',
  });

  // El build cacheado conserva el ultimo cases.json elegido: se reescribe
  // siempre para no depurar el ejemplo equivocado.
  await writeCases(artifacts.cases, artifacts.harness.casesJson, caseIndex);

  try {
    await vscode.workspace.fs.delete(artifacts.results, { useTrash: false });
  } catch {
    // no existia: es el caso normal
  }

  const compilerDir = path.dirname(toolchain.compiler);
  const config: vscode.DebugConfiguration = {
    type: 'cppdbg',
    request: 'launch',
    name: `LeetCode: ${question.questionFrontendId}. ${question.title}`,
    program: artifacts.exe.fsPath,
    args: [artifacts.cases.fsPath, artifacts.results.fsPath],
    cwd: artifacts.buildDir.fsPath,
    externalConsole: false,
    stopAtEntry: false,
    MIMode: debuggerTool.mode,
    environment: [
      { name: 'PATH', value: compilerDir + path.delimiter + (process.env.PATH ?? '') },
    ],
    setupCommands: [
      {
        description: 'Habilitar pretty-printing de la STL',
        text: '-enable-pretty-printing',
        ignoreFailures: true,
      },
    ],
  };
  if (debuggerTool.path) {
    config.miDebuggerPath = debuggerTool.path;
  }

  return {
    name: config.name,
    config,
    resultsPath: artifacts.results.fsPath,
    caseIndex,
    labels: artifacts.harness.labels,
  };
}

async function writeCases(
  casesUri: vscode.Uri,
  casesJson: string,
  selection: DebugCaseSelection,
): Promise<void> {
  const all = JSON.parse(casesJson) as unknown[][];
  const selected = selection === 'all' ? all : [all[selection]].filter(Boolean);
  if (selected.length === 0) {
    throw new Error('No encontre los ejemplos de este problema.');
  }
  await vscode.workspace.fs.writeFile(casesUri, Buffer.from(JSON.stringify(selected), 'utf8'));
}

/** Lee la salida que dejo el programa al terminar la sesion de depuracion. */
export async function readDebugResults(resultsPath: string): Promise<LocalCaseResult[]> {
  try {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(resultsPath));
    return parseResults(Buffer.from(bytes).toString('utf8'));
  } catch {
    return [];
  }
}
