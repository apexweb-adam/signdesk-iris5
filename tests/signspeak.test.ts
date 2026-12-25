import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SignSpeakClient, toCurl, type ClientOptions, type Exchange } from '../shared/signspeak.ts';
import { createSimulator, SCENARIO_URL_PREFIX } from '../shared/simulator.ts';
import { SCENARIOS } from '../shared/scenarios.ts';
import { LIVE_TEXT, startContractServer, TEST_KEY, type ContractServer } from './contract-server.ts';

let api: ContractServer;
let exchanges: Exchange[];
let waits: number[];
const video = { data: Buffer.from('fake video bytes').toString('base64'), mime_type: 'video/webm' };

const client = (options: Partial<ClientOptions> = {}) =>
  new SignSpeakClient({
    baseUrl: api.url, fetch, headers: { Authorization: `Bearer ${TEST_KEY}` },
    onExchange: (exchange) => exchanges.push(exchange),
    sleep: async (ms) => { waits.push(ms); },
    ...options,
  });

beforeEach(async () => {
  api = await startContractServer();
  exchanges = [];
  waits = [];
});
afterEach(() => api.close());

describe('translate', () => {
  it('creates a job on iris.5.glance, polls it and returns text, segments and score', async () => {
    const statuses: string[] = [];
    const result = await client().translate({ model: 'iris.5.glance', input: video, hint: 'pharmacy' }, { onStatus: (s) => statuses.push(s) });
    expect(result).toMatchObject({ text: LIVE_TEXT, confidence: 0.71, status: 'completed' });
    expect(result.segments).toHaveLength(2);
    expect(statuses).toEqual(['queued', 'in_progress', 'completed']);
    expect(api.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'POST /sign/translations', `GET /sign/translations/${result.id}`, `GET /sign/translations/${result.id}`,
    ]);
    expect(api.calls[0]!.body).toEqual({ model: 'iris.5.glance', input: video, hint: 'pharmacy', response_format: 'json' });
    expect(api.calls[0]!.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('retries 503 with the same idempotency key, so nothing is billed twice', async () => {
    api.failures.push({ status: 503, code: 'overloaded' }, { status: 500, code: 'internal_error' });
    await client().translate({ model: 'iris.5.view', input: video });
    const creates = api.calls.filter((call) => call.method === 'POST');
    expect(creates).toHaveLength(3);
    expect(new Set(creates.map((call) => call.headers['idempotency-key'])).size).toBe(1);
    expect(waits.slice(0, 2)).toEqual([500, 1000]);
  });

  it('waits at least Retry-After on 429 rate_limited', async () => {
    api.failures.push({ status: 429, code: 'rate_limited', headers: { 'retry-after': '7' } });
    await client().translate({ model: 'iris.5.glance', input: video });
    expect(waits[0]).toBe(7000);
  });

  it.each([undefined, 'too_many_requests'])('retries a 429 with the code %s', async (code) => {
    api.failures.push({ status: 429, code });
    await client().translate({ model: 'iris.5.glance', input: video });
    expect(waits[0]).toBe(500);
  });

  it.each([[429, 'quota_exceeded'], [402, 'insufficient_credits'], [422, 'unsupported_media']])('does not retry %i %s', async (status, code) => {
    api.failures.push({ status, code });
    await expect(client().translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code, status, requestId: expect.stringMatching(/^req_/) });
    expect(api.calls).toHaveLength(1);
  });

  it('gives up after three retries', async () => {
    api.failures.push(...Array.from({ length: 9 }, () => ({ status: 503, code: 'overloaded' })));
    await expect(client().translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code: 'overloaded' });
    expect(api.calls).toHaveLength(4);
  });

  it('reports a failed job with its own code', async () => {
    api.jobError = { code: 'processing_failed', message: 'The model could not process the input.' };
    await expect(client().translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code: 'processing_failed' });
  });

  it('cancels the job upstream when the signer cancels', async () => {
    const controller = new AbortController();
    // The client's own timer, not the test's instant one.
    const real = new SignSpeakClient({ baseUrl: api.url, fetch, headers: { Authorization: `Bearer ${TEST_KEY}` } });
    const pending = real.translate({ model: 'iris.5.glance', input: video }, {
      signal: controller.signal, onStatus: () => setTimeout(() => controller.abort(), 5),
    });
    await expect(pending).rejects.toMatchObject({ code: 'canceled' });
    expect(api.calls.at(-1)!.path).toMatch(/\/cancel$/);
  });

  it('stops at the deadline and cancels the job', async () => {
    let clock = 0;
    const slow = client({ now: () => (clock += 400), jobTimeoutMs: 1500 });
    await expect(slow.translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code: 'job_timeout' });
    expect(api.calls.at(-1)!.path).toMatch(/\/cancel$/);
  });

  it('turns a dead connection into network_error', async () => {
    const offline = client({ fetch: async () => { throw new TypeError('fetch failed'); } });
    await expect(offline.translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code: 'network_error' });
    expect(exchanges).toHaveLength(4);
    expect(exchanges[0]!.status).toBeNull();
  });
});

it('generates a signing avatar video for a reply', async () => {
  const made = await client().generate({ text: 'Your refill is ready.' });
  expect(api.calls[0]!.body).toEqual({ model: 'slg.3.md', input: { text: 'Your refill is ready.' } });
  expect(made.output?.url).toContain('/media/avatar.mp4');
});

it('sends a correction once and never retries it', async () => {
  await client().feedback({ segment_id: 'seg_1', rating: 'bad', correction: 'two pills' });
  expect(api.calls[0]!.body).toEqual({ segment_id: 'seg_1', rating: 'bad', correction: 'two pills' });
  api.failures.push({ status: 503, code: 'overloaded' });
  await expect(client().feedback({ segment_id: 'seg_1', rating: 'bad' })).rejects.toMatchObject({ code: 'overloaded' });
  expect(api.calls).toHaveLength(2);
});

describe('inspector exchanges', () => {
  it('never contain the key, the video or a signed URL', async () => {
    await client().translate({ model: 'iris.5.glance', input: video });
    await client().generate({ text: `my key is ${TEST_KEY}` });
    const shown = JSON.stringify(exchanges) + exchanges.map(toCurl).join();
    expect(shown).not.toContain(TEST_KEY);
    expect(shown).not.toContain(video.data);
    expect(shown).not.toContain('X-Signature');
    expect(shown).toContain('req_contract_');
    expect(exchanges[0]).toMatchObject({ status: 202, simulated: false, url: 'https://api.sign-speak.com/v1/sign/translations' });
  });

  it('copies as curl with the key as a shell variable and quotes escaped', async () => {
    await client().generate({ text: "It's ready" });
    expect(toCurl(exchanges[0]!)).toContain('Bearer $SIGN_SPEAK_API_KEY');
    expect(toCurl(exchanges[0]!)).toContain(String.raw`It'\''s ready`);
  });
});

describe('simulator', () => {
  const simulated = () => client({ baseUrl: 'https://api.sign-speak.com/v1', fetch: createSimulator({ queueMs: 0, runMs: 0 }), headers: {}, simulated: true });

  it.each(SCENARIOS.map((scenario) => [scenario.id, scenario] as const))('plays %s through the real client', async (id, scenario) => {
    const result = await simulated().translate({ model: 'iris.5.glance', input: { url: SCENARIO_URL_PREFIX + id } });
    expect(result.text).toBe(scenario.sentences.join(' '));
    expect(result.model).toContain('simulated');
    expect(result.confidence).toBeNull();
    expect(exchanges.every((exchange) => exchange.simulated)).toBe(true);
  });

  it('refuses to make up a translation for a real video', async () => {
    await expect(simulated().translate({ model: 'iris.5.glance', input: video })).rejects.toMatchObject({ code: 'demo_cannot_translate' });
  });

  it('moves through queued and in_progress like the real job', async () => {
    let clock = 0;
    const statuses: string[] = [];
    await client({ fetch: createSimulator({ now: () => clock }), sleep: async (ms) => { clock += ms; } })
      .translate({ model: 'iris.5.glance', input: { url: `${SCENARIO_URL_PREFIX}pharmacy-refill` } }, { onStatus: (s) => statuses.push(s) });
    expect(statuses).toEqual(['queued', 'in_progress', 'completed']);
  });
});
