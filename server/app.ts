/**
 * The SignDesk backend: serves the built app and forwards a short allowlist of
 * calls to Sign-Speak. The key lives here (or in the visitor's tab) and never in
 * a log line, a response or a file.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PLACES } from '../shared/scenarios.ts';
import { AVATAR_MODEL, isIrisModel, SIGN_SPEAK_BASE } from '../shared/signspeak.ts';

export interface AppOptions {
  apiKey?: string;
  upstream?: string;
  staticDir?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  /** Creates (translations, generations) per client address per minute. */
  createsPerMinute?: number;
  /** Polls, cancels and model lists per client address per minute. */
  readsPerMinute?: number;
  now?: () => number;
  /** Creates on the shared server key by everyone together, per rolling day. Protects the account quota on a public host. */
  sharedCreatesPerDay?: number;
}

const MAX_BODY = 70 * 1024 * 1024; // a 50 MB clip as base64, plus JSON
const ID = '[A-Za-z0-9_-]{1,128}';
const ROUTES: { method: string; path: RegExp; creates?: boolean }[] = [
  { method: 'GET', path: /^\/models$/ },
  { method: 'POST', path: /^\/sign\/translations$/, creates: true },
  { method: 'GET', path: new RegExp(`^/sign/translations/${ID}$`) },
  { method: 'POST', path: new RegExp(`^/sign/translations/${ID}/cancel$`) },
  { method: 'POST', path: /^\/sign\/generations$/, creates: true },
  { method: 'GET', path: new RegExp(`^/sign/generations/${ID}$`) },
  { method: 'POST', path: new RegExp(`^/sign/generations/${ID}/cancel$`) },
  { method: 'POST', path: /^\/feedback$/, creates: true },
];
const PASS_BACK = /^(content-type|request-id|location|retry-after|idempotent-replayed|x-ratelimit-.+)$/i;
const KEY = /^s8k_(?:sk|pk)_[A-Za-z0-9_-]{8,200}$/;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
  'x-frame-options': 'DENY',
};

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'payload_too_large', 'This is too large. Record a shorter clip.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const HINTS = new Set<unknown>(Object.values(PLACES).map((place) => place.hint));
const MAX_TEXT = 1000;
const MAX_SMALL_BODY = 64 * 1024;
const isText = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT;
const hasOnly = (value: object, names: string[]) => Object.keys(value).every((name) => names.includes(name));

/**
 * The exact requests SignDesk makes: an uploaded clip or an avatar clip made
 * through this server, one short reply to sign, or a fix to a line translated
 * here. Every other field of the API is refused, so a new one cannot be used to
 * spend the shared key.
 */
function isOurs(path: string, json: Record<string, unknown>, madeHere: Set<string>): boolean {
  if (path === '/feedback') {
    return hasOnly(json, ['segment_id', 'rating', 'correction']) && typeof json.segment_id === 'string' && madeHere.has(`segment ${json.segment_id}`) &&
      json.rating === 'bad' && isText(json.correction);
  }
  const input = (json.input && typeof json.input === 'object' ? json.input : {}) as Record<string, unknown>;
  if (path === '/sign/generations') return hasOnly(json, ['model', 'input']) && hasOnly(input, ['text']) && isText(input.text);
  if (!hasOnly(json, ['model', 'input', 'hint', 'response_format']) || !(json.hint === undefined || HINTS.has(json.hint))) return false;
  if (!(json.response_format === undefined || json.response_format === 'json')) return false;
  if ('url' in input) return hasOnly(input, ['url']) && typeof input.url === 'string' && madeHere.has(`clip ${input.url}`);
  return hasOnly(input, ['data', 'mime_type']) && typeof input.data === 'string' && input.data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(input.data) && typeof input.mime_type === 'string' && /^video\/[\w.-]{1,30}$/.test(input.mime_type);
}

/** Checks a create and returns what to send: the parsed JSON, so a repeated field cannot hide a second value. */
function checkCreate(path: string, body: Buffer, shared: boolean, madeHere: Set<string>): Buffer {
  let json: Record<string, unknown> | null;
  try {
    json = JSON.parse(body.toString('utf8')) as Record<string, unknown> | null;
  } catch {
    throw new HttpError(400, 'invalid_parameter', 'The body is not valid JSON.');
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new HttpError(400, 'invalid_parameter', 'The body is not a JSON object.');
  if (path !== '/feedback' && !(path === '/sign/translations' ? isIrisModel(json.model) : json.model === AVATAR_MODEL)) {
    throw new HttpError(400, 'invalid_model', 'SignDesk only sends iris.5.* and avatar jobs.');
  }
  if (shared && !isOurs(path, json, madeHere)) {
    throw new HttpError(400, 'invalid_parameter', 'This server only takes uploaded clips, short replies and fixes to them.');
  }
  return Buffer.from(JSON.stringify(json));
}

export function createApp(options: AppOptions = {}) {
  const {
    apiKey, staticDir, upstream = SIGN_SPEAK_BASE, fetch: send = globalThis.fetch,
    timeoutMs = 60_000, createsPerMinute = 20, readsPerMinute = 300, now = Date.now, sharedCreatesPerDay = 400,
  } = options;
  const windows = new Map<string, { until: number; count: number }>();

  /** "translations slrtx_1", "clip https://...", "segment seg_1": each kind is accepted only where it belongs. */
  const madeHere = new Set<string>();
  /** Jobs, avatar links and translated lines made with the shared key: the only ones it accepts back. */
  const remember = (kind: string, payload: Buffer) => {
    try {
      const job = JSON.parse(payload.toString('utf8')) as { id?: unknown; output?: { url?: unknown } | null; segments?: { id?: unknown }[] } | null;
      const made: [string, unknown][] = [[kind, job?.id], ['clip', job?.output?.url], ...(job?.segments ?? []).map((segment): [string, unknown] => ['segment', segment.id])];
      for (const [type, id] of made) if (typeof id === 'string') madeHere.add(`${type} ${id}`);
      for (const oldest of madeHere) {
        if (madeHere.size <= 5000) break;
        madeHere.delete(oldest);
      }
    } catch { /* Not JSON: nothing to remember. */ }
  };

  // Everyone together, on the shared key only. A visitor's own key is not counted here.
  let sharedDay = { until: 0, count: 0 };
  const limitShared = () => {
    const at = now();
    if (sharedDay.until <= at) sharedDay = { until: at + 86_400_000, count: 0 };
    if (++sharedDay.count > sharedCreatesPerDay) throw new HttpError(429, 'rate_limited', 'The shared live demo has used its calls for today. Add your own Sign-Speak key to keep going.');
  };

  /** Behind a reverse proxy on this machine, the visitor's address is the one the proxy wrote. */
  const clientOf = (req: IncomingMessage) => {
    const peer = req.socket.remoteAddress ?? 'unknown';
    const forwarded = req.headers['x-forwarded-for'];
    if ((peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1') && typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0]!.trim();
    }
    return peer;
  };

  const limit = (kind: 'create' | 'read', client: string) => {
    const address = `${kind} ${client}`;
    const at = now();
    if (windows.size > 5000) for (const [key, entry] of windows) if (entry.until <= at) windows.delete(key);
    const entry = windows.get(address);
    if (!entry || entry.until <= at) windows.set(address, { until: at + 60_000, count: 1 });
    else if (++entry.count > (kind === 'create' ? createsPerMinute : readsPerMinute)) throw new HttpError(429, 'rate_limited', 'Too many calls in a minute. Wait and try again.');
  };

  async function proxy(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const route = ROUTES.find((r) => r.method === req.method && r.path.test(path));
    if (!route) throw new HttpError(404, 'not_found', 'SignDesk does not forward this call.');
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'cross_site', 'Open SignDesk directly.');

    const own = req.headers['x-signspeak-key'];
    if (own !== undefined && !KEY.test(String(own))) {
      throw new HttpError(401, 'invalid_api_key', 'That does not look like a Sign-Speak key (s8k_sk_... or s8k_pk_...).');
    }
    const key = own ? String(own) : apiKey;
    if (!key) throw new HttpError(401, 'missing_api_key', 'No Sign-Speak key is set.');
    limit(route.creates ? 'create' : 'read', clientOf(req));
    if (route.creates && !own && apiKey) limitShared();

    // A shared key reads and cancels only the jobs that were made here.
    const [, , kind = '', jobId] = path.split('/');
    if (!own && jobId && !madeHere.has(`${kind} ${jobId}`)) throw new HttpError(404, 'not_found', 'This job was not made here.');

    // Only creates carry a body. Anything sent with a cancel is left unread.
    const received = route.creates ? await readBody(req, path === '/sign/translations' ? MAX_BODY : MAX_SMALL_BODY) : undefined;
    const body = received && checkCreate(path, received, !own, madeHere);

    const idempotencyKey = req.headers['idempotency-key'];
    let answer: Response;
    let payload: Buffer;
    try {
      answer = await send(`${upstream}${path}`, {
        method: req.method,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(body?.length && { 'Content-Type': 'application/json' }),
          ...(typeof idempotencyKey === 'string' && { 'Idempotency-Key': idempotencyKey }),
        },
        body: body?.length ? new Uint8Array(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      payload = Buffer.from(await answer.arrayBuffer());
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      throw new HttpError(timedOut ? 504 : 502, timedOut ? 'timeout' : 'upstream_unreachable', 'Sign-Speak did not answer.');
    }
    if (!own && path.startsWith('/sign/')) remember(kind, payload);
    for (const [name, value] of answer.headers) if (PASS_BACK.test(name)) res.setHeader(name, value);
    res.setHeader('cache-control', 'no-store');
    res.writeHead(answer.status).end(payload);
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    if (!staticDir) throw new HttpError(404, 'not_found', 'Not found.');
    let file = normalize(join(staticDir, pathname));
    if (file !== normalize(staticDir) && !file.startsWith(normalize(staticDir + sep))) throw new HttpError(404, 'not_found', 'Not found.');
    let info = await stat(file).catch(() => null);
    if (info?.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file).catch(() => null);
    }
    if (!info) throw new HttpError(404, 'not_found', 'Not found.');

    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.setHeader('cache-control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.setHeader('accept-ranges', 'bytes');
    // Safari will not play a video from a server that ignores byte ranges.
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
    if (range && start > end) {
      res.writeHead(416, { 'content-range': `bytes */${info.size}` }).end();
      return;
    }
    res.writeHead(range ? 206 : 200, {
      'content-length': Math.max(0, end - start + 1),
      ...(range && { 'content-range': `bytes ${start}-${end}/${info.size}` }),
    });
    if (req.method === 'HEAD' || info.size === 0) res.end();
    else await pipeline(createReadStream(file, { start, end }), res);
  }

  /** Handles a request, or resolves false when `next` should (the Vite dev server). */
  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    try {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      const isApi = pathname.startsWith('/api/');
      if (!isApi && !staticDir) return false;
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
      if (pathname === '/api/config') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ app: 'signdesk', serverKey: Boolean(apiKey) }));
      } else if (pathname.startsWith('/api/v1/')) await proxy(req, res, pathname.slice('/api/v1'.length));
      else if (!isApi && (req.method === 'GET' || req.method === 'HEAD')) await serveStatic(req, res, pathname);
      else throw new HttpError(404, 'not_found', 'Not found.');
    } catch (error) {
      const known = error instanceof HttpError ? error : error instanceof URIError ? new HttpError(400, 'invalid_path', 'Bad path.') : null;
      if (res.headersSent) {
        res.destroy();
        return true;
      }
      res.writeHead(known?.status ?? 500, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ error: { type: 'signdesk_error', code: known?.code ?? 'internal_error', message: known?.message ?? 'Something went wrong.' } }));
    }
    return true;
  };
}
