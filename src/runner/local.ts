import * as vscode from 'vscode';
import type { Question } from '../api/types';
import { compareOutputs } from './compare';
import { CompileError, runLocal } from './cpp/execute';
import { INSTALL_HINT, resolveCompiler, type Toolchain } from './cpp/toolchain';

let cachedCompiler: Toolchain | undefined;

function config() {
  const cfg = vscode.workspace.getConfiguration('leetcode');
  return {
    compilerPath: cfg.get<string>('cpp.compiler', ''),
    flagsRaw: cfg.get<string>('cpp.flags', '-std=gnu++20 -O2 -Wall'),
    timeoutMs: cfg.get<number>('cpp.timeoutMs', 5000),
  };
}

export async function compilerToolchain(): Promise<Toolchain> {
  if (cachedCompiler) {
    return cachedCompiler;
  }
  const { compilerPath } = config();
  const found = await resolveCompiler(compilerPath);
  if (!found) {
    throw new Error(INSTALL_HINT);
  }
  cachedCompiler = found;
  return found;
}

export function resetCompilerCache(): void {
  cachedCompiler = undefined;
}

export interface CaseOutcome {
  index: number;
  passed: boolean;
  actual?: string;
  expected?: string;
  detail?: string;
}

export interface LocalExecution {
  cases: CaseOutcome[];
  compileError?: string;
  stderr?: string;
}

export async function executeLocal(
  question: Question,
  solutionUri: vscode.Uri,
  context: vscode.ExtensionContext,
): Promise<LocalExecution> {
  const { flagsRaw, timeoutMs } = config();
  const toolchain = await compilerToolchain();

  const outcome = await runLocal(question, solutionUri, {
    compiler: toolchain.compiler,
    flags: flagsRaw.split(/\s+/).filter(Boolean),
    timeoutMs,
    harnessDir: vscode.Uri.joinPath(context.extensionUri, 'lc_harness'),
    cacheDir: vscode.Uri.joinPath(context.globalStorageUri, 'build'),
  }).catch((error: unknown) => {
    if (error instanceof CompileError) {
      return { compileError: error.output } as const;
    }
    throw error;
  });

  if ('compileError' in outcome) {
    return { cases: [], compileError: outcome.compileError };
  }

  const cases: CaseOutcome[] = [];
  for (let i = 0; i < outcome.caseCount; i++) {
    const result = outcome.results.find((r) => r.index === i);

    if (!result) {
      cases.push({
        index: i,
        passed: false,
        expected: outcome.expectations[i],
        detail: outcome.timedOut
          ? 'Tiempo de ejecucion excedido.'
          : 'El programa termino antes de ejecutar este caso (crash o salida anticipada).',
      });
      continue;
    }
    if (result.error) {
      cases.push({
        index: i,
        passed: false,
        expected: outcome.expectations[i],
        detail: `Excepcion: ${result.error}`,
      });
      continue;
    }

    const expected = outcome.expectations[i];
    const comparison = compareOutputs(result.actual, expected);
    cases.push({
      index: i,
      passed: comparison.passed,
      actual: result.actual,
      expected,
      detail: comparison.detail,
    });
  }

  return { cases, stderr: outcome.stderr };
}
