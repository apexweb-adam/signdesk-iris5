/**
 * A strict stand-in for api.sign-speak.com, written from the published OpenAPI
 * document and guides (docs.sign-speak.com, read 24 December 2026). It rejects
 * what the real API documents as invalid, so a drifting client fails here.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// Assembled so secret scanners do not mistake a fixture for a key.
export const TEST_KEY = ['s8k', 'sk', 'testfixture000000'].join('_');
export const LIVE_TEXT = 'I need to refill my metformin, 500 mg. I have one pill left.';

export interface ContractServer {
  url: string;
  server: Server;
  calls: { method: string; path: string; headers: IncomingMessage['headers']; body: any }[];
  /** Answers to give before behaving normally, first in first out. */
  failures: { status: number; code?: string; headers?: Record<string, string> }[];
  jobError: { code: string; message: string } | null;
  close: () => Promise<void>;
}

export async function startContractServer({ pollsUntilDone = 2, text = LIVE_TEXT } = {}): Promise<ContractServer> {
  const jobs = new Map<string, { kind: 'translations' | 'generations'; polls: number; model: string; canceled: boolean }>();
  const byIdempotencyKey = new Map<string, { id: string; body: string }>();
  let counter = 0;

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const path = (req.url ?? '').replace(/^\/v1/, '');
    const body = raw ? JSON.parse(raw) : undefined;
    state.calls.push({ method: req.method ?? '', path, headers: req.headers, body });
    const requestId = `req_contract_${++counter}`;
    const send = (status: number, value: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, {
        'content-type': 'application/json', 'request-id': requestId,
        'x-ratelimit-remaining-requests': '599', 'x-internal-secret': 'never-forward', ...headers,
      });
      res.end(JSON.stringify(value));
    };
    const fail = (status: number, code: string, message = code, param: string | null = null, headers?: Record<string, string>) =>
      send(status, { error: { type: 'invalid_request_error', code, message, param }, request_id: requestId }, headers);

    if (path === '/media/avatar.mp4') return void res.writeHead(200, { 'content-type': 'video/mp4' }).end();
    if (!req.headers.authorization) return fail(401, 'missing_api_key');
    if (req.headers.authorization !== `Bearer ${TEST_KEY}`) return fail(401, 'invalid_api_key', 'The API key is not valid.');
    const planned = state.failures.shift();
    if (planned) return planned.code ? fail(planned.status, planned.code, planned.code, null, planned.headers) : send(planned.status, {}, planned.headers);

    if (req.method === 'GET' && path === '/models') return send(200, { object: 'list', data: [{ id: 'iris.5.glance', status: 'active' }] });

    if (req.method === 'POST' && path === '/feedback') {
      const extra = Object.keys(body).filter((name) => !['segment_id', 'rating', 'correction', 'comment'].includes(name));
      if (!body.segment_id || !['good', 'bad'].includes(body.rating) || extra.length) return fail(400, 'invalid_parameter');
      return send(201, { id: 'fb_1', object: 'feedback', segment_id: body.segment_id, created_at: 1 });
    }

    const create = /^\/sign\/(translations|generations)$/.exec(path);
    if (req.method === 'POST' && create) {
      const kind = create[1] as 'translations' | 'generations';
      const allowed = kind === 'translations'
        ? ['model', 'input', 'hint', 'response_format', 'metadata']
        : ['model', 'input', 'avatar', 'size', 'background', 'background_color', 'metadata'];
      const unknown = Object.keys(body).find((name) => !allowed.includes(name));
      if (unknown) return fail(400, 'invalid_parameter', `Unknown field ${unknown}`, unknown);
      if (kind === 'translations' ? !/^iris\.5\.(glimpse|glance|view|gaze)$/.test(body.model) : body.model !== 'slg.3.md') return fail(400, 'invalid_model');
      const shape = Object.keys(body.input ?? {}).sort().join();
      if (!(kind === 'translations' ? ['data,mime_type', 'url', 'file_id'] : ['text', 'segments', 'file_id']).includes(shape)) return fail(400, 'invalid_parameter', 'input', 'input');
      if (shape === 'data,mime_type' && !/^[A-Za-z0-9+/]+=*$/.test(body.input.data)) return fail(422, 'unsupported_media');
      const idempotencyKey = String(req.headers['idempotency-key'] ?? '');
      const seen = byIdempotencyKey.get(idempotencyKey);
      if (seen && seen.body !== raw) return fail(422, 'idempotency_key_reused');
      const id = seen?.id ?? `${kind === 'translations' ? 'slrtx' : 'slggen'}_${counter}`;
      if (!seen) {
        jobs.set(id, { kind, polls: 0, model: body.model, canceled: false });
        if (idempotencyKey) byIdempotencyKey.set(idempotencyKey, { id, body: raw });
      }
      return send(202, view(id), { location: `/v1/sign/${kind}/${id}`, ...(seen && { 'idempotent-replayed': 'true' }) });
    }

    const single = /^\/sign\/(translations|generations)\/([^/]+)(\/cancel)?$/.exec(path);
    const job = single && jobs.get(single[2]!);
    if (!single || !job || job.kind !== single[1]) return fail(404, 'not_found');
    if (single[3]) {
      if (req.method !== 'POST') return fail(405, 'method_not_allowed');
      job.canceled = true;
    } else job.polls += 1;
    return send(200, view(single[2]!));
  });

  function view(id: string) {
    const job = jobs.get(id)!;
    const finished = job.polls >= pollsUntilDone;
    const status = job.canceled ? 'canceled' : !finished ? (job.polls === 0 ? 'queued' : 'in_progress') : state.jobError ? 'failed' : 'completed';
    const done = status === 'completed';
    const base = { id, status, created_at: 1, model: `${job.model}-2026-12-01`, error: status === 'failed' ? { type: 'api_error', ...state.jobError } : null, a_new_field: true };
    if (job.kind === 'generations') {
      const url = `${state.url}/media/avatar.mp4?X-Signature=abc`;
      return { ...base, object: 'sign.generation', output: done ? { file_id: 'file_out', url, expires_at: 9e9, mime_type: 'video/mp4' } : null };
    }
    const sentences = text.split(/(?<=\.)\s/);
    return {
      ...base, object: 'sign.translation', text: done ? text : null, confidence: done ? 0.71 : null,
      segments: done ? sentences.map((sentence, i) => ({ id: `seg_${i}`, start: i * 2, end: i * 2 + 2, text: sentence })) : [],
      usage: done ? { input_seconds: 4 } : null,
    };
  }

  const state: ContractServer = {
    url: '', server, calls: [], failures: [], jobError: null,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  return state;
}
