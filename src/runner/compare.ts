export interface Comparison {
  passed: boolean;
  detail?: string;
}

function numbersClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(b));
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return numbersClose(a, b);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => valuesEqual(item, b[i]));
  }
  return a === b;
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/**
 * Compara la salida del runner local con la esperada.
 *
 * Se normaliza via JSON para no depender del espaciado, y los numeros se
 * comparan con tolerancia porque LeetCode imprime doubles como "2.00000".
 * Si alguna de las dos no es JSON valido, se cae a comparacion de texto.
 */
export function compareOutputs(actual: string | undefined, expected: string | undefined): Comparison {
  if (expected === undefined) {
    return { passed: false, detail: 'Este problema no expone la salida esperada.' };
  }
  if (actual === undefined) {
    return { passed: false, detail: 'El caso no produjo resultado.' };
  }

  const left = tryParse(actual);
  const right = tryParse(expected);

  if (left.ok && right.ok) {
    return valuesEqual(left.value, right.value)
      ? { passed: true }
      : { passed: false, detail: `Esperado: ${expected}\nObtenido: ${actual}` };
  }

  return actual.trim() === expected.trim()
    ? { passed: true }
    : { passed: false, detail: `Esperado: ${expected}\nObtenido: ${actual}` };
}
