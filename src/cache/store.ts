import * as vscode from 'vscode';

interface Envelope<T> {
  savedAt: number;
  value: T;
}

/**
 * Cache en disco dentro de globalStorageUri. Sobrevive reinicios del editor y
 * permite abrir enunciados ya visitados sin red.
 */
export class JsonStore {
  constructor(private readonly dir: vscode.Uri) {}

  private file(key: string): vscode.Uri {
    return vscode.Uri.joinPath(this.dir, `${key}.json`);
  }

  async read<T>(key: string, ttlMs?: number): Promise<T | undefined> {
    try {
      const data = await vscode.workspace.fs.readFile(this.file(key));
      const parsed = JSON.parse(Buffer.from(data).toString('utf8')) as Envelope<T>;
      if (ttlMs !== undefined && Date.now() - parsed.savedAt > ttlMs) {
        return undefined;
      }
      return parsed.value;
    } catch {
      return undefined;
    }
  }

  async write<T>(key: string, value: T): Promise<void> {
    try {
      await vscode.workspace.fs.createDirectory(this.dir);
      const envelope: Envelope<T> = { savedAt: Date.now(), value };
      const payload = Buffer.from(JSON.stringify(envelope), 'utf8');
      await vscode.workspace.fs.writeFile(this.file(key), payload);
    } catch {
      // La cache es best-effort: si falla, seguimos funcionando contra la API.
    }
  }

  async clear(): Promise<void> {
    try {
      await vscode.workspace.fs.delete(this.dir, { recursive: true, useTrash: false });
    } catch {
      // nada que borrar
    }
  }
}
