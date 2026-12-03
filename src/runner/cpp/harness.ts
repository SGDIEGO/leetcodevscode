import type { MetaData, Question } from '../../api/types';
import { validateCustomCase, type CustomCase } from './tests-format';

const LIST_NODE_DEF = `struct ListNode {
    int val;
    ListNode *next;
    ListNode() : val(0), next(nullptr) {}
    ListNode(int x) : val(x), next(nullptr) {}
    ListNode(int x, ListNode *next) : val(x), next(next) {}
};`;

const TREE_NODE_DEF = `struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode() : val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
};`;

interface TypeInfo {
  cpp: string;
  parse: string;
  dump: string;
}

const TYPES: Record<string, TypeInfo> = {
  integer: { cpp: 'int', parse: 'to_int', dump: 'dump' },
  long: { cpp: 'long long', parse: 'to_long', dump: 'dump' },
  double: { cpp: 'double', parse: 'to_double', dump: 'dump' },
  boolean: { cpp: 'bool', parse: 'to_bool', dump: 'dump' },
  string: { cpp: 'string', parse: 'to_str', dump: 'dump' },
  character: { cpp: 'char', parse: 'to_char', dump: 'dump' },
  'integer[]': { cpp: 'vector<int>', parse: 'to_int_vec', dump: 'dump' },
  'integer[][]': { cpp: 'vector<vector<int>>', parse: 'to_int_mat', dump: 'dump' },
  'string[]': { cpp: 'vector<string>', parse: 'to_str_vec', dump: 'dump' },
  'string[][]': { cpp: 'vector<vector<string>>', parse: 'to_str_mat', dump: 'dump' },
  'character[]': { cpp: 'vector<char>', parse: 'to_char_vec', dump: 'dump' },
  'character[][]': { cpp: 'vector<vector<char>>', parse: 'to_char_mat', dump: 'dump' },
  'double[]': { cpp: 'vector<double>', parse: 'to_double_vec', dump: 'dump' },
  'double[][]': { cpp: 'vector<vector<double>>', parse: 'to_double_mat', dump: 'dump' },
  'boolean[]': { cpp: 'vector<bool>', parse: 'to_bool_vec', dump: 'dump' },
  ListNode: { cpp: 'ListNode*', parse: 'to_list<ListNode>', dump: 'dump_list<ListNode>' },
  'ListNode[]': {
    cpp: 'vector<ListNode*>',
    parse: 'to_list_vec<ListNode>',
    dump: 'dump_list_vec<ListNode>',
  },
  TreeNode: { cpp: 'TreeNode*', parse: 'to_tree<TreeNode>', dump: 'dump_tree<TreeNode>' },
  'TreeNode[]': {
    cpp: 'vector<TreeNode*>',
    parse: 'to_tree_vec<TreeNode>',
    dump: 'dump_tree_vec<TreeNode>',
  },
};

export class UnsupportedProblemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedProblemError';
  }
}

/**
 * LeetCode publica los tipos en dos formatos: el antiguo (`integer[]`,
 * `integer[][]`) y el actual con genericos (`list<integer>`,
 * `list<list<integer>>`). Se normaliza el segundo a la forma con corchetes
 * para poder resolverlo contra TYPES.
 */
export function normalizeTypeName(type: string): string {
  const trimmed = type.trim();
  const list = /^list<(.+)>$/i.exec(trimmed);
  return list ? `${normalizeTypeName(list[1])}[]` : trimmed;
}

function resolveType(type: string, kind: 'parametro' | 'retorno' = 'parametro'): TypeInfo {
  const info = TYPES[normalizeTypeName(type)];
  if (!info) {
    throw new UnsupportedProblemError(`Tipo de ${kind} no soportado: ${type}`);
  }
  return info;
}

export type CaseKind = 'example' | 'custom';

export interface GeneratedHarness {
  mainCpp: string;
  casesJson: string;
  caseCount: number;
  /** Salida esperada por caso, cuando LeetCode la expone. */
  expectations: (string | undefined)[];
  /** Distingue ejemplos oficiales de casos propios de `tests.json`. */
  caseKinds: CaseKind[];
  /** Etiquetas listas para la UI: "Ejemplo 1", "Test 1"... */
  labels: string[];
}

function buildLabels(kinds: CaseKind[]): string[] {
  let examples = 0;
  let custom = 0;
  return kinds.map((kind) =>
    kind === 'example' ? `Ejemplo ${++examples}` : `Test ${++custom}`,
  );
}

export function parseMetaData(question: Question): MetaData {
  try {
    return JSON.parse(question.metaData) as MetaData;
  } catch {
    throw new UnsupportedProblemError('Este problema no expone metadatos de funcion.');
  }
}

/**
 * `exampleTestcaseList` solo trae las entradas; la salida esperada vive en el
 * HTML del enunciado. Hay dos formatos en circulacion:
 *   - antiguo: <pre>Input: ...\nOutput: [0,1]\nExplanation: ...</pre>
 *   - nuevo:   <p><strong>Output:</strong> <code>[0,1]</code></p>
 * Se normaliza el HTML a texto y se alinea cada salida con su bloque "Input:".
 * Solo se aceptan salidas JSON-validas para no inventar falsos fallos.
 */
export function extractExpectedOutputs(content: string): (string | undefined)[] {
  const text = content
    .replace(/<\/(p|div|pre|li|tr|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

  const lines = text.split('\n').map((line) => line.trim());
  const inputs = lines
    .map((line, index) => (/^Input:/i.test(line) ? index : -1))
    .filter((index) => index >= 0);

  const outputs: (string | undefined)[] = [];
  inputs.forEach((start, position) => {
    const end = position + 1 < inputs.length ? inputs[position + 1] : lines.length;

    for (let i = start + 1; i < end; i++) {
      const match = /^Output:\s*(.*)$/i.exec(lines[i]);
      if (!match) {
        continue;
      }

      let value = match[1].trim();
      for (let j = i + 1; j < end; j++) {
        const next = lines[j];
        if (!next || /^(Explanation|Note|Constraints|Follow ?up|Example|Input)\b/i.test(next)) {
          break;
        }
        value += ` ${next}`;
      }

      try {
        JSON.parse(value);
        outputs.push(value);
      } catch {
        outputs.push(undefined);
      }
      return;
    }

    outputs.push(undefined);
  });

  return outputs;
}

/**
 * Cada ejemplo de `exampleTestcaseList` viene como lineas, una por argumento.
 * Algunos problemas anaden la salida esperada al final; si no, se toma del HTML.
 */
function splitExamples(
  question: Question,
  paramCount: number,
): { inputs: string[][]; expectations: (string | undefined)[] } {
  const inputs: string[][] = [];
  const expectations: (string | undefined)[] = [];
  const parsed = extractExpectedOutputs(question.content ?? '');
  const htmlOutputs = parsed.length === question.exampleTestcaseList.length ? parsed : [];

  question.exampleTestcaseList.forEach((raw, index) => {
    const lines = raw
      .trim()
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === paramCount + 1) {
      inputs.push(lines.slice(0, paramCount));
      expectations.push(lines[paramCount]);
    } else if (lines.length === paramCount) {
      inputs.push(lines);
      expectations.push(htmlOutputs[index]);
    } else {
      throw new UnsupportedProblemError(
        `Los ejemplos de este problema no se pueden mapear a la firma (${lines.length} lineas, ${paramCount} parametros).`,
      );
    }
  });

  if (inputs.length === 0) {
    throw new UnsupportedProblemError('El problema no tiene ejemplos ejecutables.');
  }
  return { inputs, expectations };
}

/**
 * `data_input` que espera el juez remoto: los argumentos de todos los ejemplos,
 * separados por salto de linea y sin la salida esperada.
 */
export function buildDataInput(question: Question): string {
  const meta = parseMetaData(question);
  if (!Array.isArray(meta.params)) {
    throw new UnsupportedProblemError('Metadatos de funcion incompletos.');
  }
  const { inputs } = splitExamples(question, meta.params.length);
  return inputs.map((args) => args.join('\n')).join('\n');
}

function cppString(value: string): string {
  return `"${value.replace(/\\/g, '/').replace(/"/g, '\\"')}"`;
}

export function generateHarness(
  question: Question,
  solutionPath: string,
  solutionCode = '',
  customCases: CustomCase[] = [],
): GeneratedHarness {
  const meta = parseMetaData(question);

  if (meta.classname) {
    throw new UnsupportedProblemError(
      'Los problemas de diseno (clase con metodos) todavia no tienen runner local. Usa "Ejecutar en LeetCode".',
    );
  }
  if (!meta.name || !Array.isArray(meta.params)) {
    throw new UnsupportedProblemError('Metadatos de funcion incompletos.');
  }

  const params = meta.params;
  for (const param of params) {
    resolveType(param.type);
  }
  customCases.forEach((testCase, index) => validateCustomCase(meta, testCase, index));

  const returnType = meta.return?.type ?? 'void';
  const returnInfo = returnType === 'void' ? undefined : resolveType(returnType, 'retorno');

  const { inputs, expectations } = splitExamples(question, params.length);
  const allInputs: string[][] = inputs.map((args) => [...args]);
  const allExpectations: (string | undefined)[] = [...expectations];
  const caseKinds: CaseKind[] = inputs.map(() => 'example');

  for (const testCase of customCases) {
    const args = testCase.input.map((value) => {
      const text = JSON.stringify(value);
      if (text === undefined) {
        throw new UnsupportedProblemError(
          'Un caso propio contiene un valor que no se puede serializar a JSON.',
        );
      }
      return text;
    });

    let expectedText: string | undefined;
    if (testCase.expected !== undefined) {
      expectedText = JSON.stringify(testCase.expected);
      if (expectedText === undefined) {
        throw new UnsupportedProblemError(
          'La salida esperada de un caso propio no se puede serializar a JSON.',
        );
      }
    }

    allInputs.push(args);
    allExpectations.push(expectedText);
    caseKinds.push('custom');
  }

  const source = solutionCode || question.codeSnippets.find((s) => s.langSlug === 'cpp')?.code || '';

  const defs: string[] = [];
  if (returnType.includes('ListNode') || params.some((p) => p.type.includes('ListNode'))) {
    if (!/struct\s+ListNode/.test(source)) {
      defs.push(LIST_NODE_DEF);
    }
  }
  if (returnType.includes('TreeNode') || params.some((p) => p.type.includes('TreeNode'))) {
    if (!/struct\s+TreeNode/.test(source)) {
      defs.push(TREE_NODE_DEF);
    }
  }

  const decls = params
    .map((param, i) => `      auto p${i} = lc::${resolveType(param.type).parse}(c.at(${i}));`)
    .join('\n');
  const args = params.map((_, i) => `p${i}`).join(', ');

  const body =
    returnType === 'void'
      ? [
          `      Solution sol;`,
          `      sol.${meta.name}(${args});`,
          params.length > 0
            ? `      out.emit((int)i, lc::dump(p0), "");`
            : `      out.emit((int)i, "null", "");`,
        ]
      : [
          `      Solution sol;`,
          `      auto r = sol.${meta.name}(${args});`,
          `      out.emit((int)i, lc::${returnInfo!.dump}(r), "");`,
        ];

  const mainCpp = [
    '// Generado por LeetCode Workbench. No editar: se regenera en cada ejecucion.',
    '#include "lc_harness.hpp"',
    // LeetCode compila con los nombres de la libreria estandar al alcance; sin
    // esto, la plantilla oficial (`string`, `vector` sin `std::`) no compila.
    'using namespace std;',
    '',
    ...(defs.length ? [defs.join('\n\n'), ''] : []),
    `#include ${cppString(solutionPath)}`,
    '',
    'int main(int argc, char** argv) {',
    '  if (argc < 3) return 2;',
    '  try {',
    '    auto cases = lc::read_cases(argv[1]);',
    '    lc::Results out(argv[2]);',
    '    for (size_t i = 0; i < cases.size(); ++i) {',
    '      auto& c = cases[i];',
    '      try {',
    decls,
    ...body,
    '      } catch (const std::exception& e) {',
    '        out.emit((int)i, "", e.what());',
    '      } catch (...) {',
    '        out.emit((int)i, "", "excepcion desconocida");',
    '      }',
    '    }',
    '  } catch (const std::exception& e) {',
    '    std::fprintf(stderr, "%s\\n", e.what());',
    '    return 3;',
    '  }',
    '  return 0;',
    '}',
    '',
  ].join('\n');

  const casesJson = `[${allInputs.map((args) => `[${args.join(',')}]`).join(',')}]`;

  return {
    mainCpp,
    casesJson,
    caseCount: allInputs.length,
    expectations: allExpectations,
    caseKinds,
    labels: buildLabels(caseKinds),
  };
}
