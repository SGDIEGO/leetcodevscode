import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Question } from '../api/types';
import {
  blankDiagram,
  dataUriToBuffer,
  DIAGRAM_FILE_NAME,
  DiagramFileError,
  exportFileName,
  validateDiagram,
} from './diagram-format';
import { problemDir } from './workspace';

export { blankDiagram, DIAGRAM_FILE_NAME, DiagramFileError } from './diagram-format';

/** `diagram.drawio` vive junto a `solution.cpp`, dentro de la carpeta del problema. */
export function diagramUri(question: Question): vscode.Uri {
  return vscode.Uri.joinPath(problemDir(question), DIAGRAM_FILE_NAME);
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

export async function readDiagram(uri: vscode.Uri): Promise<string> {
  if (!(await exists(uri))) {
    return blankDiagram();
  }

  const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
  if (!text.trim()) {
    return blankDiagram();
  }

  validateDiagram(text);
  return text;
}

export async function writeDiagram(uri: vscode.Uri, xml: string): Promise<void> {
  validateDiagram(xml);
  await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)));
  await vscode.workspace.fs.writeFile(uri, Buffer.from(xml, 'utf8'));
}

export async function writeDiagramExport(
  uri: vscode.Uri,
  format: string,
  data: string,
): Promise<vscode.Uri> {
  const name = exportFileName(format);
  if (!name) {
    throw new DiagramFileError(`Formato de exportacion no soportado: ${format}.`);
  }

  const target = vscode.Uri.file(path.join(path.dirname(uri.fsPath), name));
  let bytes: Buffer;
  if (format.toLowerCase() === 'xml') {
    const xml = data.startsWith('data:') ? dataUriToBuffer(data).toString('utf8') : data;
    validateDiagram(xml);
    bytes = Buffer.from(xml, 'utf8');
  } else {
    bytes = dataUriToBuffer(data);
  }

  await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)));
  await vscode.workspace.fs.writeFile(target, bytes);
  return target;
}
