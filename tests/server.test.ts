import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type AppOptions } from '../server/app.ts';
import { SignSpeakClient } from '../shared/signspeak.ts';
import { LIVE_TEXT, startContractServer, TEST_KEY, type ContractServer } from './contract-server.ts';

let api: ContractServer;
let server: Server;
let base: string;
let dir: string;

async function start(options: AppOptions = {}) {
  server?.close();
  const handle = createApp({ upstream: api.url, staticDir: dir, ...options });
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const create = (body: unknown = { model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' } }, headers: Record<string, string> = {}) =>
  fetch(`${base}/api/v1/sign/translations`, { method: 'POST', body: JSON.stringify(body), headers });
const codeOf = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;

beforeEach(async () => {
  api = await startContractServer();
  dir = await mkdtemp(join(tmpdir(), 'signdesk-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<h1>desk</h1>');
  await writeFile(join(dir, 'clip.mp4'), '0123456789');
  await start({ apiKey: TEST_KEY });
});
afterEach(async () => {
  server.closeAllConnections();
  server.close();
  await api.close();
  await rm(dir, { recursive: true });
});

describe('proxy', () => {
  it('runs a whole translation with the server key and never reveals it', async () => {
    const client = new SignSpeakClient({ baseUrl: `${base}/api/v1`, fetch, sleep: async () => {} });
    const result = await client.translate({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' } });
    expect(result.text).toBe(LIVE_TEXT);
    expect(api.calls.every((call) => call.headers.authorization === `Bearer ${TEST_KEY}`)).toBe(true);
    const config = await (await fetch(`${base}/api/config`)).text();
    expect(JSON.parse(config)).toEqual({ app: 'signdesk', serverKey: true });
    expect(config).not.toContain(TEST_KEY);
  });

  it('answers for itself even next to the file that tells a static host there is no server', async () => {
    const file = await readFile(new URL('../public/api/config', import.meta.url), 'utf8');
    expect(JSON.parse(file)).toEqual({ app: 'static' });
    await mkdir(join(dir, 'api'));
    await writeFile(join(dir, 'api', 'config'), file);
    expect(await (await fetch(`${base}/api/config`)).json()).toEqual({ app: 'signdesk', serverKey: true });
  });

  it('passes back request-id and rate limits, and nothing internal', async () => {
    const response = await create();
    expect(response.status).toBe(202);
    expect(response.headers.get('request-id')).toMatch(/^req_/);
    expect(response.headers.get('x-ratelimit-remaining-requests')).toBe('599');
    expect(response.headers.get('x-internal-secret')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('uses the visitor key for that request only, and logs nothing', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    await start({});
    expect(await codeOf(await create())).toBe('missing_api_key');
    expect((await create(undefined, { 'x-signspeak-key': TEST_KEY })).status).toBe(202);
    expect(await codeOf(await create())).toBe('missing_api_key');
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('rejects a malformed key before it leaves the server', async () => {
    expect(await codeOf(await create(undefined, { 'x-signspeak-key': 'hello' }))).toBe('invalid_api_key');
    expect(api.calls).toHaveLength(0);
  });

  it.each([
    ['GET', '/api/v1/files'], ['GET', '/api/v1/usage'], ['GET', '/api/v1/sign/translations'], ['POST', '/api/v1/admin/api_keys'],
    ['DELETE', '/api/v1/sign/translations/slrtx_1'], ['GET', '/api/v1/sign/translations/..%2f..%2fusage'],
  ])('does not forward %s %s', async (method, path) => {
    expect((await fetch(base + path, { method })).status).toBe(404);
    expect(api.calls).toHaveLength(0);
  });

  it('only sends IRIS 5 and avatar jobs', async () => {
    expect(await codeOf(await create({ model: 'slr.4.md', input: {} }))).toBe('invalid_model');
    expect(await codeOf(await create(null))).toBe('invalid_parameter');
    expect((await fetch(`${base}/api/v1/sign/translations`, { method: 'POST', body: '{' })).status).toBe(400);
    expect(api.calls).toHaveLength(0);
  });

  it('refuses other websites', async () => {
    expect(await codeOf(await create(undefined, { 'sec-fetch-site': 'cross-site' }))).toBe('cross_site');
  });

  it('limits creates per minute, and polling stays free', async () => {
    let clock = 0;
    await start({ apiKey: TEST_KEY, createsPerMinute: 2, now: () => clock });
    const job = (await (await create()).json()) as { id: string };
    await create();
    expect(await codeOf(await create())).toBe('rate_limited');
    expect((await fetch(`${base}/api/v1/sign/translations/${job.id}`)).status).toBe(200);
    clock = 60_001;
    expect((await create()).status).toBe(202);
  });

  it('forwards no body with a cancel, and limits polls and cancels too', async () => {
    await start({ apiKey: TEST_KEY, readsPerMinute: 2 });
    const job = (await (await create()).json()) as { id: string };
    const cancel = () => fetch(`${base}/api/v1/sign/translations/${job.id}/cancel`, { method: 'POST', body: 'x'.repeat(50_000) });
    await cancel();
    expect(api.calls.at(-1)!.body ?? null).toBeNull();
    await cancel();
    expect(await codeOf(await cancel())).toBe('rate_limited');
  });

  it('does not let strangers bill long videos or texts to the server key', async () => {
    const linked = { model: 'iris.5.gaze', input: { url: 'https://attacker.example/4hours.mp4' } };
    expect(await codeOf(await create(linked))).toBe('invalid_parameter');
    const long = await fetch(`${base}/api/v1/sign/generations`, { method: 'POST', body: JSON.stringify({ model: 'slg.3.md', input: { text: 'A'.repeat(1001) } }) });
    expect(long.status).toBe(400);
    for (const input of [{ segments: [{ text: 'A'.repeat(50_000) }] }, { file_id: 'file_1' }, { text: 'Hi', file_id: 'file_1' }, {}]) {
      const response = await fetch(`${base}/api/v1/sign/generations`, { method: 'POST', body: JSON.stringify({ model: 'slg.3.md', input }) });
      expect(await codeOf(response)).toBe('invalid_parameter');
    }
    expect(await codeOf(await create({ model: 'iris.5.glance', input: { file_id: 'file_1' } }))).toBe('invalid_parameter');
    expect(await codeOf(await create({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' }, metadata: { a: 'b' } }))).toBe('invalid_parameter');
    expect(api.calls).toHaveLength(0);
    expect((await create(linked, { 'x-signspeak-key': TEST_KEY })).status).toBe(202);
  });

  it('takes feedback on the shared key only for a line it translated', async () => {
    const feedback = (body: string) => fetch(`${base}/api/v1/feedback`, { method: 'POST', body });
    const id = { segment_id: ['seg_1'], rating: 'bad', correction: 'x' };
    for (const body of [JSON.stringify(id), '{"anything":"at all"}', '[1,2,3]', 'null', '{"segment_id":"seg_of_someone_else","rating":"bad","correction":"x"}']) {
      expect(await codeOf(await feedback(body))).toBe('invalid_parameter');
    }
    expect(api.calls).toHaveLength(0);
    const client = new SignSpeakClient({ baseUrl: `${base}/api/v1`, fetch, sleep: async () => {} });
    const result = await client.translate({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' } });
    const segment_id = result.segments![0]!.id;
    for (const odd of [{ correction: 'x', comment: 'spam' }, { correction: '' }, { segment_id: [segment_id], correction: 'x' }]) {
      expect(await codeOf(await feedback(JSON.stringify({ segment_id, rating: 'bad', ...odd })))).toBe('invalid_parameter');
    }
    expect((await feedback(JSON.stringify({ segment_id, rating: 'bad', correction: 'two pills' }))).status).toBe(201);
  });

  it('reads and cancels on the shared key only jobs made here', async () => {
    const theirs = (await (await create(undefined, { 'x-signspeak-key': TEST_KEY })).json()) as { id: string };
    const before = api.calls.length;
    expect((await fetch(`${base}/api/v1/sign/translations/${theirs.id}`)).status).toBe(404);
    expect((await fetch(`${base}/api/v1/sign/translations/${theirs.id}/cancel`, { method: 'POST' })).status).toBe(404);
    expect(api.calls).toHaveLength(before);
    expect((await fetch(`${base}/api/v1/sign/translations/${theirs.id}`, { headers: { 'x-signspeak-key': TEST_KEY } })).status).toBe(200);
  });

  it('takes a job, a clip and a line only where each belongs', async () => {
    const client = new SignSpeakClient({ baseUrl: `${base}/api/v1`, fetch, sleep: async () => {} });
    const job = await client.translate({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' } });
    const before = api.calls.length;
    expect(await codeOf(await create({ model: 'iris.5.glance', input: { url: job.id } }))).toBe('invalid_parameter');
    const feedback = await fetch(`${base}/api/v1/feedback`, { method: 'POST', body: JSON.stringify({ segment_id: job.id, rating: 'bad', correction: 'x' }) });
    expect(await codeOf(feedback)).toBe('invalid_parameter');
    expect((await fetch(`${base}/api/v1/sign/translations/${job.segments![0]!.id}`)).status).toBe(404);
    expect((await fetch(`${base}/api/v1/sign/generations/${job.id}`)).status).toBe(404);
    expect(await codeOf(await create({ model: 'iris.5.glance', hint: 'anything', input: { data: 'AAAA', mime_type: 'video/mp4' } }))).toBe('invalid_parameter');
    for (const data of ['', '   ', 'AAAA\n', 'data:video/mp4;base64,AAAA', '====', 'A', 'AAAAA']) expect(await codeOf(await create({ model: 'iris.5.glance', input: { data, mime_type: 'video/mp4' } })), data).toBe('invalid_parameter');
    expect(api.calls).toHaveLength(before);
  });

  it('refuses a list where a word belongs, and an empty reply', async () => {
    expect(await codeOf(await create({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: ['video/mp4'] } }))).toBe('invalid_parameter');
    const empty = await fetch(`${base}/api/v1/sign/generations`, { method: 'POST', body: JSON.stringify({ model: 'slg.3.md', input: { text: ' ' } }) });
    expect(await codeOf(empty)).toBe('invalid_parameter');
    expect(api.calls).toHaveLength(0);
  });

  it('sends on what it checked, not a repeated field', async () => {
    const body = '{"model":"iris.5.glance","input":{"url":"https://attacker.example/a.mp4"},"input":{"data":"AAAA","mime_type":"video/mp4"}}';
    expect((await fetch(`${base}/api/v1/sign/translations`, { method: 'POST', body })).status).toBe(202);
    expect(api.calls[0]!.body).toEqual({ model: 'iris.5.glance', input: { data: 'AAAA', mime_type: 'video/mp4' } });
  });

  it('does not take a clip made with a visitor key on the shared key', async () => {
    const own = new SignSpeakClient({ baseUrl: `${base}/api/v1`, fetch, sleep: async () => {}, headers: { 'x-signspeak-key': TEST_KEY } });
    const made = await own.generate({ text: 'Hi' });
    expect(await codeOf(await create({ model: 'iris.5.glance', input: { url: made.output!.url } }))).toBe('invalid_parameter');
  });

  it('accepts the link of an avatar clip it just made', async () => {
    const client = new SignSpeakClient({ baseUrl: `${base}/api/v1`, fetch, sleep: async () => {} });
    const made = await client.generate({ text: 'I need a refill.' });
    expect((await client.translate({ model: 'iris.5.glance', input: { url: made.output!.url } })).status).toBe('completed');
  });

  it('answers 502 when Sign-Speak is down and 504 when it hangs', async () => {
    await start({ apiKey: TEST_KEY, fetch: async () => { throw new TypeError('down'); } });
    expect((await create()).status).toBe(502);
    await start({
      apiKey: TEST_KEY, timeoutMs: 20,
      fetch: (_input, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
    });
    expect((await create()).status).toBe(504);
  });
});

describe('static files', () => {
  it('serves the app with security headers', async () => {
    const response = await fetch(`${base}/?screen=customer`);
    expect(await response.text()).toBe('<h1>desk</h1>');
    expect(response.headers.get('permissions-policy')).toContain('camera=(self), microphone=()');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('serves byte ranges, which Safari needs for video', async () => {
    const response = await fetch(`${base}/clip.mp4`, { headers: { range: 'bytes=2-5' } });
    expect([response.status, await response.text(), response.headers.get('content-range')]).toEqual([206, '2345', 'bytes 2-5/10']);
    expect((await fetch(`${base}/clip.mp4`, { headers: { range: 'bytes=50-' } })).status).toBe(416);
  });
  it('stays inside its folder', async () => {
    expect((await fetch(`${base}/..%2f..%2f..%2f..%2fetc%2fpasswd`)).status).toBe(404);
    expect((await fetch(`${base}/%E0%A4%A`)).status).toBe(400);
  });
});
