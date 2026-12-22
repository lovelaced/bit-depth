// Drives Chrome over the DevTools protocol with no dependencies.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';

function findChrome(): string {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cache)) {
    for (const d of readdirSync(cache).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
      const p = join(cache, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (existsSync(p)) return p;
    }
  }
  for (const p of [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ]) if (existsSync(p)) return p;
  throw new Error('No Chrome found. Set CHROME=/path/to/chrome');
}

export class Page {
  logs: string[] = [];
  private id = 0;
  private pending = new Map<number, (m: { result?: any; error?: { message: string } }) => void>();
  private ws: WebSocket;
  private chrome: ChildProcess;
  private vite: ViteDevServer;
  private dir: string;

  private constructor(ws: WebSocket, chrome: ChildProcess, vite: ViteDevServer, dir: string) {
    this.ws = ws;
    this.chrome = chrome;
    this.vite = vite;
    this.dir = dir;
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id && this.pending.has(m.id)) {
        this.pending.get(m.id)!(m);
        this.pending.delete(m.id);
      } else if (m.method === 'Runtime.consoleAPICalled') {
        this.logs.push(`[${m.params.type}] ` + m.params.args.map((a: any) => a.value ?? a.description ?? '').join(' '));
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        this.logs.push('[exception] ' + (d.exception?.description ?? d.text));
      }
    };
  }

  /** Start a private dev server and browser, then open `path` (for example "/labs/ship.html"). */
  static async open(path: string, opts: { width?: number; height?: number; headed?: boolean } = {}): Promise<Page> {
    const dir = mkdtempSync(join(tmpdir(), 'lco-'));
    const vite = await createServer({
      root: new URL('..', import.meta.url).pathname,
      logLevel: 'error',
      cacheDir: join(dir, 'vite'),
      server: { port: 0, host: 'localhost', hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    await vite.listen();
    const base = vite.resolvedUrls!.local[0].replace(/\/$/, '');
    const chrome = spawn(findChrome(), [
      ...(opts.headed ? [] : ['--headless=new']),
      '--use-angle=metal', '--remote-debugging-port=0', `--user-data-dir=${join(dir, 'profile')}`,
      '--no-first-run', '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--enable-dawn-features=allow_unsafe_apis,disable_timestamp_query_conversion',
      `--window-size=${opts.width ?? 1280},${opts.height ?? 720}`, 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    const port = await new Promise<string>((res, rej) => {
      let s = '';
      chrome.stderr!.on('data', (d) => {
        s += d;
        const m = s.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//);
        if (m) res(m[1]);
      });
      chrome.on('exit', () => rej(new Error('Chrome exited early\n' + s.slice(-800))));
      setTimeout(() => rej(new Error('Chrome did not start')), 20000);
    });
    let target: { webSocketDebuggerUrl: string } | undefined;
    for (let i = 0; i < 60 && !target; i++) {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as any[];
      target = list.find((x) => x.type === 'page');
      if (!target) await new Promise((r) => setTimeout(r, 100));
    }
    const ws = new WebSocket(target!.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const page = new Page(ws, chrome, vite, dir);
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Page.navigate', { url: base + path });
    return page;
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    return new Promise((res, rej) => {
      const id = ++this.id;
      this.pending.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T>(expression: string): Promise<T> {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }

  /** Wait until the page has registered window.lab, or report why it failed. */
  async ready(timeoutMs = 90000): Promise<void> {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const s = await this.eval<string>(`globalThis.labError ? 'E' + labError : globalThis.lab ? 'ok' : ''`).catch(() => '');
      if (s === 'ok') return;
      if (s.startsWith('E')) throw new Error(s.slice(1) + '\n' + this.logs.join('\n'));
      const ex = this.logs.find((l) => l.startsWith('[exception]'));
      if (ex) throw new Error(ex);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('Page never became ready\n' + this.logs.join('\n'));
  }

  gpuErrors(): Promise<string[]> {
    return this.eval<string[]>('globalThis.__gpuErrors ?? []');
  }

  async close(): Promise<void> {
    this.ws.close();
    this.chrome.removeAllListeners('exit');
    const gone = new Promise((r) => this.chrome.once('exit', r));
    this.chrome.kill();
    await Promise.race([gone, new Promise((r) => setTimeout(r, 3000))]);
    await this.vite.close();
    try {
      rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch { /* the OS will clear it */ }
  }
}
