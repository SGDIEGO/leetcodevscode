import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import WebSocket from 'ws';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const LOGIN_URL = 'https://leetcode.com/accounts/login/';

interface BrowserCandidate {
  name: 'chrome' | 'edge' | 'chromium';
  path: string;
}

/**
 * En `auto` gana Chrome: Edge suele estar instalado en Windows y, al ir
 * primero, se comia la eleccion aunque el usuario quisiera Chrome.
 */
const WINDOWS_BROWSERS: BrowserCandidate[] = [
  { name: 'chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
  { name: 'chrome', path: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
  { name: 'chromium', path: 'C:\\Program Files\\Chromium\\Application\\chrome.exe' },
  { name: 'edge', path: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
  { name: 'edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
];

const POSIX_BROWSERS: BrowserCandidate[] = [
  { name: 'chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
  { name: 'chrome', path: '/usr/bin/google-chrome' },
  { name: 'chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
  { name: 'chromium', path: '/usr/bin/chromium' },
  { name: 'edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
  { name: 'edge', path: '/usr/bin/microsoft-edge' },
];

/** `auto` | `chrome` | `edge` | ruta absoluta al ejecutable. */
export type BrowserPreference = string;

export interface BrowserSession {
  session: string;
  csrf?: string;
}

export interface LaunchedBrowser {
  pid?: number;
}

export function findBrowser(preference: BrowserPreference = 'auto'): string | undefined {
  const wanted = (preference ?? 'auto').trim();
  if (wanted && wanted !== 'auto' && wanted !== 'chrome' && wanted !== 'edge') {
    // Ruta explicita: se respeta tal cual, sin adivinar.
    return existsSync(wanted) ? wanted : undefined;
  }

  const candidates = process.platform === 'win32' ? WINDOWS_BROWSERS : POSIX_BROWSERS;
  const filter = wanted === 'auto' || !wanted ? undefined : wanted;
  return candidates.find(
    (candidate) => (!filter || candidate.name === filter) && existsSync(candidate.path),
  )?.path;
}

/**
 * Abre un navegador real con un perfil dedicado y el puerto de depuracion
 * habilitado. El usuario inicia sesion ahi (con Google si quiere): es un
 * navegador de verdad, no un webview, asi que Google no lo bloquea.
 */
export function launchLogin(
  profileDir: string,
  options: { preference?: BrowserPreference; loginUrl?: string } = {},
): LaunchedBrowser | undefined {
  const browser = findBrowser(options.preference);
  if (!browser) {
    return undefined;
  }

  mkdirSync(profileDir, { recursive: true });

  const args = [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    // Chrome expone navigator.webdriver=true cuando se lanza con el depurador
    // remoto, y Google responde "este navegador o la app no es seguro" y corta
    // el acceso. Quitamos solo esa senal: el login lo sigue haciendo la persona.
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-search-engine-choice-screen',
    '--disable-features=Translate,MediaRouter',
    '--new-window',
    options.loginUrl ?? LOGIN_URL,
  ];

  let child: ChildProcess;
  try {
    child = spawn(browser, args, { detached: true, stdio: 'ignore', windowsHide: false });
  } catch {
    return undefined;
  }

  child.unref();
  return { pid: child.pid };
}

function devToolsPort(profileDir: string): number | undefined {
  const file = path.join(profileDir, 'DevToolsActivePort');
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    const [first] = readFileSync(file, 'utf8').split('\n');
    const port = Number.parseInt(first.trim(), 10);
    return Number.isFinite(port) && port > 0 ? port : undefined;
  } catch {
    return undefined;
  }
}

interface CdpCookie {
  name: string;
  value: string;
  domain: string;
}

async function browserWebSocket(port: number): Promise<string | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return undefined;
    }
    const data = (await res.json()) as { webSocketDebuggerUrl?: string };
    return data.webSocketDebuggerUrl;
  } catch {
    return undefined;
  }
}

function cdp<T>(wsUrl: string, method: string, params: unknown = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error('CDP timeout'));
    }, 5000);

    socket.on('open', () => {
      socket.send(JSON.stringify({ id: 1, method, params }));
    });

    socket.on('message', (raw: WebSocket.RawData) => {
      let message: { id?: number; result?: T; error?: { message: string } };
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (message.id !== 1) {
        return;
      }
      clearTimeout(timer);
      socket.close();
      if (message.error) {
        reject(new Error(message.error.message));
      } else {
        resolve(message.result as T);
      }
    });

    socket.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function readCookies(port: number): Promise<CdpCookie[]> {
  const wsUrl = await browserWebSocket(port);
  if (!wsUrl) {
    return [];
  }
  try {
    const result = await cdp<{ cookies: CdpCookie[] }>(wsUrl, 'Storage.getCookies');
    return result.cookies ?? [];
  } catch {
    return [];
  }
}

interface PageTarget {
  type?: string;
  url?: string;
  webSocketDebuggerUrl?: string;
}

async function pageWebSocket(port: number): Promise<string | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return undefined;
    }
    const targets = (await res.json()) as PageTarget[];
    const usable = targets.filter((target) => target.type === 'page' && target.webSocketDebuggerUrl);
    const page =
      usable.find((target) => (target.url ?? '').includes('leetcode.com')) ?? usable[0];
    return page?.webSocketDebuggerUrl;
  } catch {
    return undefined;
  }
}

/**
 * Busca el enlace de Google en el DOM en vez de hardcodear su URL: si LeetCode
 * cambia el endpoint, seguimos funcionando mientras el boton exista.
 */
const GOOGLE_LINK_EXPRESSION = `(() => {
  const anchors = Array.from(document.querySelectorAll('a[href]'));
  const direct = anchors.find((a) => /\\/accounts\\/google\\/login/i.test(a.href));
  if (direct) return direct.href;
  const byText = anchors.find((a) => /google/i.test(a.textContent || ''));
  if (byText) return byText.href;
  const control = Array.from(
    document.querySelectorAll('button, [role="button"], div[tabindex]'),
  ).find((element) => /google/i.test(element.textContent || ''));
  const link = control && control.closest('a[href]');
  return link ? link.href : null;
})()`;

/**
 * Lleva la pestana de login directo al boton "Continuar con Google".
 *
 * Se abre primero la pagina de login normal porque es la que sabemos que carga
 * bien; despues se navega al enlace de Google descubierto en el DOM. Devuelve
 * `false` si no lo encuentra a tiempo, y entonces el usuario simplemente usa la
 * pagina de login que ya tiene delante.
 */
export async function openGoogleSignIn(profileDir: string, timeoutMs = 25000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const port = devToolsPort(profileDir);
    if (port) {
      const wsUrl = await pageWebSocket(port);
      if (wsUrl) {
        try {
          const evaluated = await cdp<{ result?: { value?: string | null } }>(
            wsUrl,
            'Runtime.evaluate',
            { expression: GOOGLE_LINK_EXPRESSION, returnByValue: true },
          );
          const href = evaluated.result?.value;
          if (href && /^https?:\/\//.test(href)) {
            await cdp(wsUrl, 'Page.navigate', { url: href });
            return true;
          }
        } catch {
          // Todavia carga, o Cloudflare esta validando: se reintenta.
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  return false;
}

async function probe(session: string, csrf: string): Promise<{ signedIn: boolean; username?: string }> {
  try {
    const res = await fetch('https://leetcode.com/graphql/', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': UA,
        origin: 'https://leetcode.com',
        referer: 'https://leetcode.com/problemset/all/',
        cookie: `LEETCODE_SESSION=${session}; csrftoken=${csrf}`,
        'x-csrftoken': csrf,
      },
      body: JSON.stringify({ query: 'query{userStatus{isSignedIn username}}' }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await res.text();
    if (!text.trimStart().startsWith('{')) {
      return { signedIn: false };
    }
    const payload = JSON.parse(text) as {
      data?: { userStatus?: { isSignedIn: boolean; username?: string } };
    };
    const status = payload.data?.userStatus;
    return status ? { signedIn: status.isSignedIn, username: status.username } : { signedIn: false };
  } catch {
    return { signedIn: false };
  }
}

export interface WaitOptions {
  timeoutMs: number;
  isCancelled: () => boolean;
  onTick?: (message: string) => void;
}

/**
 * Espera a que aparezca una sesion valida. La cookie puede existir antes del
 * login (LeetCode emite una anonima), asi que se valida contra userStatus.
 */
export async function waitForSession(
  profileDir: string,
  options: WaitOptions,
): Promise<BrowserSession> {
  const deadline = Date.now() + options.timeoutMs;
  let lastRejected: string | undefined;

  while (Date.now() < deadline) {
    if (options.isCancelled()) {
      throw new Error('Inicio de sesion cancelado.');
    }

    const port = devToolsPort(profileDir);
    if (port) {
      const cookies = await readCookies(port);
      const session = cookies.find(
        (cookie) => cookie.name === 'LEETCODE_SESSION' && cookie.domain.includes('leetcode.com'),
      );

      if (session && session.value !== lastRejected) {
        const csrf = cookies.find((cookie) => cookie.name === 'csrftoken')?.value ?? '';
        const status = await probe(session.value, csrf);
        if (status.signedIn) {
          return { session: session.value, csrf };
        }
        lastRejected = session.value;
        options.onTick?.('Sesion detectada pero aun no valida. Esperando el login...');
      }
    }

    options.onTick?.('Esperando a que inicies sesion en la ventana del navegador...');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error(
    'No se detecto el inicio de sesion. Cierra la ventana del navegador e intenta de nuevo.',
  );
}

export function closeBrowser(pid: number | undefined): void {
  if (!pid) {
    return;
  }
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => undefined);
    return;
  }
  try {
    process.kill(-pid);
  } catch {
    try {
      process.kill(pid);
    } catch {
      // ya no existe
    }
  }
}
