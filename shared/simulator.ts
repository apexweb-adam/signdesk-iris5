/**
 * An in-memory stand-in for the Sign-Speak v1 contract, shaped like `fetch`.
 *
 * It answers only for the bundled scenarios, which carry their script in
 * `simulated:` URLs. It never makes up a translation for anyone's own video.
 */
import type { Segment, SignTranslation } from './signspeak.ts';
import { SCENARIOS } from './scenarios.ts';

export const SCENARIO_URL_PREFIX = 'simulated:';

interface StoredJob {
  readyAt: number;
  startAt: number;
  result: SignTranslation;
}

const reply = (status: number, body: unknown, requestId: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'request-id': requestId, ...extra },
  });

/** What IRIS 5 really returned for a sample, saved by scripts/record-samples.ts. */
export interface RecordedRun {
  file: string;
  model: string;
  text: string;
  confidence: number | null;
  segments: Segment[];
}

interface SimulatorOptions {
  recorded?: Partial<Record<string, RecordedRun>>;
  now?: () => number;
  queueMs?: number;
  runMs?: number;
}

export function createSimulator({ recorded = {}, now = Date.now, queueMs = 500, runMs = 1100 }: SimulatorOptions = {}): typeof fetch {
  const jobs = new Map<string, StoredJob>();
  let counter = 0;

  return async (input, init) => {
    init?.signal?.throwIfAborted();
    const requestId = `req_simulated_${++counter}`;
    const path = String(input).replace(/^.*\/v1/, '');
    const fail = (status: number, code: string, message: string) =>
      reply(status, { error: { type: 'invalid_request_error', code, message, param: null }, request_id: requestId }, requestId);

    if (init?.method === 'POST' && path === '/sign/translations') {
      const body = JSON.parse(String(init.body)) as { model: string; input: { url?: string } };
      const scenario = SCENARIOS.find((item) => body.input.url === SCENARIO_URL_PREFIX + item.id);
      if (!scenario) {
        return fail(422, 'demo_cannot_translate', 'Demo mode cannot read your signing. Add a Sign-Speak key to run IRIS 5 on it.');
      }
      const createdAt = now();
      let clock = 0;
      const run = recorded[scenario.id];
      const id = `slrtx_simulated_${counter}`;
      const result: SignTranslation = {
        id,
        object: 'sign.translation',
        status: 'completed',
        model: run ? `${run.model} (recorded)` : `${body.model} (simulated)`,
        created_at: Math.floor(createdAt / 1000),
        text: run?.text ?? scenario.sentences.join(' '),
        confidence: run?.confidence ?? null,
        segments: run?.segments ?? scenario.sentences.map((text, index) => {
          const start = clock;
          clock += Math.max(1.2, text.split(' ').length * 0.35);
          return { id: `seg_simulated_${counter}_${index}`, start: +start.toFixed(3), end: +clock.toFixed(3), text };
        }),
        usage: { input_seconds: 0 },
      };
      jobs.set(id, { startAt: createdAt + queueMs, readyAt: createdAt + queueMs + runMs, result });
      return reply(202, { ...result, status: 'queued', text: null, segments: [], usage: null }, requestId, {
        location: `/v1/sign/translations/${id}`,
      });
    }

    const match = /^\/sign\/translations\/([^/]+)(\/cancel)?$/.exec(path);
    const job = match?.[1] ? jobs.get(match[1]) : undefined;
    if (!job) return fail(404, 'not_found', 'The simulator has no such resource.');
    if (match?.[2]) {
      jobs.delete(job.result.id);
      return reply(200, { ...job.result, status: 'canceled', text: null, segments: [] }, requestId);
    }
    if (now() >= job.readyAt) return reply(200, job.result, requestId);
    const status = now() >= job.startAt ? 'in_progress' : 'queued';
    return reply(200, { ...job.result, status, text: null, segments: [], usage: null }, requestId);
  };
}
