import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface Toolchain {
  compiler: string;
  kind: 'gcc' | 'clang';
}

const WINDOWS_CANDIDATES = [
  'C:\\msys64\\ucrt64\\bin\\g++.exe',
  'C:\\msys64\\mingw64\\bin\\g++.exe',
  'C:\\msys64\\clang64\\bin\\clang++.exe',
  'C:\\msys64\\ucrt64\\bin\\clang++.exe',
  'C:\\mingw64\\bin\\g++.exe',
  'C:\\Program Files\\LLVM\\bin\\clang++.exe',
  'C:\\Program Files (x86)\\LLVM\\bin\\clang++.exe',
];

const POSIX_CANDIDATES = [
  '/usr/bin/g++',
  '/usr/local/bin/g++',
  '/opt/homebrew/bin/g++',
  '/usr/bin/clang++',
];

const DEBUGGER_CANDIDATES_WIN = [
  'C:\\msys64\\ucrt64\\bin\\gdb.exe',
  'C:\\msys64\\mingw64\\bin\\gdb.exe',
  'C:\\msys64\\clang64\\bin\\gdb.exe',
  'C:\\mingw64\\bin\\gdb.exe',
];

const DEBUGGER_CANDIDATES_POSIX = ['/usr/bin/gdb', '/usr/local/bin/gdb', '/opt/homebrew/bin/gdb'];

async function locate(command: string): Promise<string | undefined> {
  try {
    const finder = process.platform === 'win32' ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(finder, [command], { timeout: 5000 });
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)[0];
  } catch {
    return undefined;
  }
}

async function works(compiler: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(compiler, ['--version'], { timeout: 5000 });
    return /g\+\+|clang/.test(stdout);
  } catch {
    return false;
  }
}

function kindOf(compiler: string): 'gcc' | 'clang' {
  return /clang/i.test(compiler) ? 'clang' : 'gcc';
}

/**
 * Orden: ruta configurada -> PATH -> instalaciones conocidas (MSYS2 primero,
 * porque es lo que el juez usa por debajo).
 */
export async function resolveCompiler(configured: string): Promise<Toolchain | undefined> {
  if (configured.trim()) {
    const explicit = configured.trim();
    return (await works(explicit)) ? { compiler: explicit, kind: kindOf(explicit) } : undefined;
  }

  const fromPath = (await locate('g++')) ?? (await locate('clang++'));
  if (fromPath && (await works(fromPath))) {
    return { compiler: fromPath, kind: kindOf(fromPath) };
  }

  const candidates = process.platform === 'win32' ? WINDOWS_CANDIDATES : POSIX_CANDIDATES;
  for (const candidate of candidates) {
    if (existsSync(candidate) && (await works(candidate))) {
      return { compiler: candidate, kind: kindOf(candidate) };
    }
  }

  return undefined;
}

export const INSTALL_HINT =
  'No encontre un compilador de C++. Instala MSYS2 (https://www.msys2.org) y ejecuta ' +
  '"pacman -S mingw-w64-ucrt-x86_64-gcc", o define "leetcode.cpp.compiler" con la ruta a g++.exe.';

export interface Debugger {
  mode: 'gdb' | 'lldb';
  /** Ruta al ejecutable. En macOS con lldb se omite: cpptools usa el suyo. */
  path?: string;
}

async function debuggerWorks(command: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(command, ['--version'], { timeout: 5000 });
    return /gdb|lldb/i.test(stdout);
  } catch {
    return false;
  }
}

/**
 * gdb suele vivir junto al compilador de MSYS2 (ucrt64/bin), no en el PATH de
 * Windows. Se mira primero ahi para que el toolchain sea coherente.
 */
export async function resolveDebugger(
  configured: string,
  compiler: string,
): Promise<Debugger | undefined> {
  if (configured.trim()) {
    const explicit = configured.trim();
    return (await debuggerWorks(explicit)) ? { mode: 'gdb', path: explicit } : undefined;
  }

  const nearCompiler = path.join(
    path.dirname(compiler),
    process.platform === 'win32' ? 'gdb.exe' : 'gdb',
  );
  if (existsSync(nearCompiler) && (await debuggerWorks(nearCompiler))) {
    return { mode: 'gdb', path: nearCompiler };
  }

  const fromPath = await locate('gdb');
  if (fromPath && (await debuggerWorks(fromPath))) {
    return { mode: 'gdb', path: fromPath };
  }

  const candidates =
    process.platform === 'win32' ? DEBUGGER_CANDIDATES_WIN : DEBUGGER_CANDIDATES_POSIX;
  for (const candidate of candidates) {
    if (existsSync(candidate) && (await debuggerWorks(candidate))) {
      return { mode: 'gdb', path: candidate };
    }
  }

  if (process.platform === 'darwin') {
    return { mode: 'lldb' };
  }
  return undefined;
}

export const DEBUGGER_HINT =
  'No encontre un depurador (gdb). En MSYS2 ejecuta ' +
  '"pacman -S mingw-w64-ucrt-x86_64-gdb" (UCRT64), o define "leetcode.cpp.debugger" con la ruta a gdb.exe.';
