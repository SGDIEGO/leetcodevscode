import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  parseCustomTests,
  serializeCustomTests,
  TESTS_FILE_NAME,
  type CustomCase,
} from './tests-format';

export { TESTS_FILE_NAME, type CustomCase } from './tests-format';

/** `tests.json` vive junto a `solution.cpp`, dentro de la carpeta del problema. */
export function testsUri(solutionUri: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(vscode.Uri.file(path.dirname(solutionUri.fsPath)), TESTS_FILE_NAME);
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export async function readCustomTests(solutionUri: vscode.Uri): Promise<CustomCase[]> {
  const uri = testsUri(solutionUri);
  if (!(await exists(uri))) {
    return [];
  }
  const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  return parseCustomTests(text);
}

export async function writeCustomTests(
  solutionUri: vscode.Uri,
  cases: CustomCase[],
): Promise<vscode.Uri> {
  const uri = testsUri(solutionUri);

  // Escribir por detras de un editor con cambios sin guardar los perderia.
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString());
  if (open?.isDirty) {
    throw new Error('Guarda tests.json antes de modificarlo desde la extension.');
  }

  await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)));
  await vscode.workspace.fs.writeFile(uri, Buffer.from(serializeCustomTests(cases), 'utf8'));
  return uri;
}

export async function ensureCustomTestsFile(solutionUri: vscode.Uri): Promise<vscode.Uri> {
  const uri = testsUri(solutionUri);
  if (!(await exists(uri))) {
    await writeCustomTests(solutionUri, []);
  }
  return uri;
}

export async function addCustomTest(
  solutionUri: vscode.Uri,
  testCase: CustomCase,
): Promise<CustomCase[]> {
  const cases = await readCustomTests(solutionUri);
  cases.push(testCase);
  await writeCustomTests(solutionUri, cases);
  return cases;
}

export async function removeCustomTest(
  solutionUri: vscode.Uri,
  index: number,
): Promise<CustomCase[]> {
  const cases = await readCustomTests(solutionUri);
  cases.splice(index, 1);
  await writeCustomTests(solutionUri, cases);
  return cases;
}
