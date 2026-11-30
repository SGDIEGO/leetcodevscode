import * as vscode from 'vscode';

export const ORIGIN = 'https://leetcode.com';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const KEY_SESSION = 'leetcode.session';
const KEY_CSRF = 'leetcode.csrf';

let secrets: vscode.SecretStorage | undefined;

export function bindSecrets(storage: vscode.SecretStorage): void {
  secrets = storage;
}

export class AuthError extends Error {
  constructor(message = 'La sesion de LeetCode no es valida o expiro.') {
    super(message);
    this.name = 'AuthError';
  }
}

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'RequestError';
  }
}

export interface Credentials {
  session: string;
  csrf: string;
}

export async function getCredentials(): Promise<Credentials | undefined> {
  if (!secrets) {
    return undefined;
  }
  const session = await secrets.get(KEY_SESSION);
  if (!session) {
    return undefined;
  }
  return { session, csrf: (await secrets.get(KEY_CSRF)) ?? '' };
}

export async function saveSession(session: string, csrf?: string): Promise<void> {
  if (!secrets) {
    throw new Error('SecretStorage no inicializado');
  }
  await secrets.store(KEY_SESSION, session);
  if (csrf) {
    await secrets.store(KEY_CSRF, csrf);
  }
}

export async function saveCsrf(csrf: string): Promise<void> {
  await secrets?.store(KEY_CSRF, csrf);
}

export async function clearSession(): Promise<void> {
  await secrets?.delete(KEY_SESSION);
  await secrets?.delete(KEY_CSRF);
}

/**
 * Acepta cualquiera de estas formas y devuelve lo que haya encontrado:
 *   - el valor crudo de LEETCODE_SESSION
 *   - "LEETCODE_SESSION=abc; csrftoken=xyz"
 *   - "Cookie: LEETCODE_SESSION=abc; csrftoken=xyz"
 */
export function parseCookieInput(raw: string): { session?: string; csrf?: string } {
  const text = raw.trim().replace(/^cookie\s*:\s*/i, '');
  if (!text) {
    return {};
  }
  if (!text.includes('=')) {
    return { session: text };
  }

  const out: { session?: string; csrf?: string } = {};
  for (const part of text.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) {
      continue;
    }
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === 'LEETCODE_SESSION') {
      out.session = value;
    } else if (key === 'csrftoken') {
      out.csrf = value;
    }
  }
  return out;
}

function setCookies(headers: Headers): string[] {
  const anyHeaders = headers as unknown as { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === 'function') {
    return anyHeaders.getSetCookie();
  }
  const raw = headers.get('set-cookie');
  return raw ? [raw] : [];
}

function cookieValue(headers: Headers, name: string): string | undefined {
  for (const cookie of setCookies(headers)) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(cookie);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

/**
 * Django exige que el header x-csrftoken coincida con la cookie csrftoken, y
 * ese token solo lo emite el servidor. Lo pedimos en el primer request.
 */
export async function refreshCsrf(session: string): Promise<string> {
  const paths = ['/', '/problemset/all/'];
  for (const path of paths) {
    try {
      const res = await fetch(ORIGIN + path, {
        headers: {
          cookie: `LEETCODE_SESSION=${session}`,
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'follow',
      });
      const csrf = cookieValue(res.headers, 'csrftoken');
      if (csrf) {
        return csrf;
      }
    } catch {
      // probamos el siguiente path
    }
  }
  throw new AuthError(
    'LeetCode no devolvio un token CSRF. La cookie puede estar incompleta o expirada.',
  );
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  retries?: number;
  /** Permite consultas publicas (listado, enunciados) sin sesion iniciada. */
  allowAnonymous?: boolean;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const credentials = await getCredentials();
  if (!credentials && !options.allowAnonymous) {
    throw new AuthError('No hay sesion iniciada. Usa "LeetCode: Iniciar sesion".');
  }

  let csrf = credentials?.csrf ?? '';
  if (credentials && !csrf) {
    csrf = await refreshCsrf(credentials.session);
    await saveCsrf(csrf);
  }

  const url = path.startsWith('http') ? path : ORIGIN + path;
  const headers: Record<string, string> = {
    'user-agent': USER_AGENT,
    accept: 'application/json',
    origin: ORIGIN,
    referer: `${ORIGIN}/problemset/all/`,
  };
  if (credentials) {
    headers.cookie = `LEETCODE_SESSION=${credentials.session}; csrftoken=${csrf}`;
    headers['x-csrftoken'] = csrf;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }

  const retries = options.retries ?? 1;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method: options.method ?? (options.body !== undefined ? 'POST' : 'GET'),
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        redirect: 'follow',
      });

      if (res.status === 401 || res.status === 403 || res.url.includes('/accounts/login')) {
        throw new AuthError();
      }
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) {
          throw new RequestError(`LeetCode respondio ${res.status}`, res.status);
        }
        throw new RequestError(`LeetCode respondio ${res.status} ${res.statusText}`, res.status);
      }

      const text = await res.text();
      const trimmed = text.trimStart();
      if (trimmed.startsWith('<')) {
        // HTML en lugar de JSON: muro de login o challenge de Cloudflare.
        throw new AuthError(
          'LeetCode devolvio una pagina HTML en lugar de datos. Puede ser un bloqueo de Cloudflare o una sesion expirada.',
        );
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new RequestError('Respuesta JSON invalida de LeetCode');
      }
    } catch (error) {
      lastError = error;
      if (error instanceof AuthError) {
        throw error;
      }
      const status = error instanceof RequestError ? error.status : undefined;
      const retryable = status === undefined || status >= 500 || status === 429;
      if (attempt === retries || !retryable) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
