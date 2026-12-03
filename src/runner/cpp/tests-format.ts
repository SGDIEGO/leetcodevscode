import type { MetaData } from '../../api/types';

export const TESTS_FILE_NAME = 'tests.json';

/**
 * Caso propio definido por el usuario en `tests.json`, junto a `solution.cpp`.
 * `input` sigue el orden de los parametros de la firma; `expected` es opcional.
 */
export interface CustomCase {
  input: unknown[];
  expected?: unknown;
}

export class TestsFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestsFileError';
  }
}

/** Acepta la forma corta (`["()"]`) y la forma con salida (`{ "input": [...], "expected": ... }`). */
function normalizeCase(entry: unknown, index: number): CustomCase {
  if (Array.isArray(entry)) {
    return { input: entry };
  }

  if (entry && typeof entry === 'object') {
    const record = entry as { input?: unknown; expected?: unknown };
    if (Array.isArray(record.input)) {
      return 'expected' in record
        ? { input: record.input, expected: record.expected }
        : { input: record.input };
    }
  }

  throw new TestsFileError(
    `El caso ${index + 1} debe ser una lista de argumentos o un objeto con "input".`,
  );
}

export function parseCustomTests(text: string): CustomCase[] {
  if (!text.trim()) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new TestsFileError(
      `tests.json no es JSON valido: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!Array.isArray(parsed)) {
    throw new TestsFileError('tests.json debe contener una lista de casos.');
  }

  return parsed.map((entry, index) => normalizeCase(entry, index));
}

export function serializeCustomTests(cases: CustomCase[]): string {
  return `${JSON.stringify(cases, null, 2)}\n`;
}

/** Vista de una linea para quick picks y mensajes. */
export function formatCustomCase(testCase: CustomCase): string {
  return testCase.input.map((value) => JSON.stringify(value) ?? String(value)).join(', ');
}

export function validateCustomCase(meta: MetaData, testCase: CustomCase, index?: number): void {
  const position = index === undefined ? 'El caso' : `El caso ${index + 1}`;

  if (!Array.isArray(testCase.input)) {
    throw new TestsFileError(`${position} no tiene una lista "input".`);
  }
  if (!Array.isArray(meta.params)) {
    throw new TestsFileError('Los metadatos del problema no exponen los parametros.');
  }
  if (testCase.input.length !== meta.params.length) {
    throw new TestsFileError(
      `${position} tiene ${testCase.input.length} valor(es), pero ${meta.name}() espera ${meta.params.length}.`,
    );
  }
}
