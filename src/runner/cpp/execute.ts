import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Question } from '../../api/types';
import { generateHarness, type CaseKind, type GeneratedHarness } from './harness';
import { readCustomTests } from './tests';

export interface LocalRunOptions {
  compiler: string;
  flags: string[];
  timeoutMs: number;
  harnessDir: vscode.Uri;
  cacheDir: vscode.Uri;
}

export interface BuildOptions {
  compiler: string;
  flags: string[];
  harnessDir: vscode.Uri;
  cacheDir: vscode.Uri;
  /** run.exe / debug.exe: mantiene separados los binarios de cada modo. */
  exeName: string;
}

export interface BuildArtifacts {
  harness: GeneratedHarness;
  buildDir: vscode.Uri;
  exe: vscode.Uri;
  cases: vscode.Uri;
  results: vscode.Uri;
}

export interface LocalCaseResult {
  index: number;
  actual?: string;
  error?: string;
}

export interface LocalRunOutcome {
  caseCount: number;
  expectations: (string | undefined)[];
  caseKinds: CaseKind[];
  labels: string[];
  results: LocalCaseResult[];
  timedOut: boolean;
  stderr: string;
}

export class CompileError extends Error {
  constructor(
    message: string,
    readonly output: string,
  ) {
    super(message);
    this.name = 'CompileError';
  }
}

interface ProcResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ProcResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        cwd: options.cwd,
        timeout: options.timeout ?? 60_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        env: options.env,
      },
      (error, stdout, stderr) => {
        const err = error as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        resolve({
          code: err ? (typeof err.code === 'number' ? err.code : null) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
          timedOut: Boolean(err?.killed),
        });
      },
    );
  });
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export function parseResults(raw: string): LocalCaseResult[] {
  const out: LocalCaseResult[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const parsed = JSON.parse(trimmed) as { index: number; actual: string; error: string };
      out.push({
        index: parsed.index,
        actual: parsed.error ? undefined : parsed.actual,
        error: parsed.error || undefined,
      });
    } catch {
      // linea truncada por un crash a mitad de escritura
    }
  }
  return out;
}

/**
 * Genera `main.cpp`, los casos y compila si hace falta. Lo comparten el runner
 * normal (optimizado) y la depuracion (-O0 -g3): mismo harness, distinto binario.
 */
export async function buildHarness(
  question: Question,
  solutionUri: vscode.Uri,
  options: BuildOptions,
): Promise<BuildArtifacts> {
  const solutionBytes = await vscode.workspace.fs.readFile(solutionUri);
  const solutionCode = Buffer.from(solutionBytes).toString('utf8');

  const customCases = await readCustomTests(solutionUri);
  const harness = generateHarness(question, solutionUri.fsPath, solutionCode, customCases);
  const harnessBytes = await vscode.workspace.fs.readFile(
    vscode.Uri.joinPath(options.harnessDir, 'lc_harness.hpp'),
  );

  const hash = createHash('sha256')
    .update(solutionCode)
    .update(harness.mainCpp)
    .update(harness.casesJson)
    .update(harnessBytes)
    .update(options.flags.join(' '))
    .update(options.exeName)
    .update(options.compiler)
    .digest('hex')
    .slice(0, 16);

  const buildDir = vscode.Uri.joinPath(options.cacheDir, hash);
  const exeUri = vscode.Uri.joinPath(buildDir, options.exeName);
  const mainUri = vscode.Uri.joinPath(buildDir, 'main.cpp');
  const casesUri = vscode.Uri.joinPath(buildDir, 'cases.json');
  const resultsUri = vscode.Uri.joinPath(buildDir, 'results.jsonl');

  if (!(await exists(exeUri))) {
    await vscode.workspace.fs.createDirectory(buildDir);
    await vscode.workspace.fs.writeFile(mainUri, Buffer.from(harness.mainCpp, 'utf8'));
    await vscode.workspace.fs.writeFile(casesUri, Buffer.from(harness.casesJson, 'utf8'));
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(buildDir, 'lc_harness.hpp'),
      harnessBytes,
    );

    const baseFlags = [...options.flags];
    const attempts = baseFlags.includes('-static') ? [baseFlags] : [[...baseFlags, '-static'], baseFlags];

    let compile: ProcResult | undefined;
    for (const flags of attempts) {
      compile = await runProcess(
        options.compiler,
        [mainUri.fsPath, '-o', exeUri.fsPath, ...flags],
        { cwd: buildDir.fsPath, timeout: 120_000 },
      );
      if (compile.code === 0) {
        break;
      }
    }

    if (!compile || compile.code !== 0) {
      const output = [compile?.stdout, compile?.stderr].filter(Boolean).join('\n').trim();
      throw new CompileError('La compilacion fallo.', output);
    }
  }

  return { harness, buildDir, exe: exeUri, cases: casesUri, results: resultsUri };
}

export async function runLocal(
  question: Question,
  solutionUri: vscode.Uri,
  options: LocalRunOptions,
): Promise<LocalRunOutcome> {
  const artifacts = await buildHarness(question, solutionUri, {
    compiler: options.compiler,
    flags: options.flags,
    harnessDir: options.harnessDir,
    cacheDir: options.cacheDir,
    exeName: process.platform === 'win32' ? 'run.exe' : 'run',
  });
  const { harness, buildDir, exe, cases, results } = artifacts;

  try {
    await vscode.workspace.fs.delete(results, { useTrash: false });
  } catch {
    // no existia: es el caso normal
  }

  const totalTimeout = Math.min(
    120_000,
    Math.max(options.timeoutMs, 1000) * Math.max(1, harness.caseCount) + 2000,
  );

  const env: NodeJS.ProcessEnv = { ...process.env };
  const compilerDir = path.dirname(options.compiler);
  env.PATH = compilerDir + path.delimiter + (env.PATH ?? '');

  const execution = await runProcess(
    exe.fsPath,
    [cases.fsPath, results.fsPath],
    { cwd: buildDir.fsPath, timeout: totalTimeout, env },
  );

  const rawResults = (await exists(results))
    ? Buffer.from(await vscode.workspace.fs.readFile(results)).toString('utf8')
    : '';

  return {
    caseCount: harness.caseCount,
    expectations: harness.expectations,
    caseKinds: harness.caseKinds,
    labels: harness.labels,
    results: parseResults(rawResults),
    timedOut: execution.timedOut,
    stderr: execution.stderr,
  };
}
