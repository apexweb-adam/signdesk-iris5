/**
 * Typed client for the Sign-Speak v1 REST API.
 *
 * The same class runs in three places: against the SignDesk proxy, straight
 * against api.sign-speak.com, and against the in-memory simulator. Only `fetch`
 * and the base URL change, so the demo exercises the code a live key uses.
 */

export const SIGN_SPEAK_BASE = 'https://api.sign-speak.com/v1';

export const IRIS_MODELS = [
  { id: 'iris.5.glimpse', label: 'Glimpse', note: 'Fastest' },
  { id: 'iris.5.glance', label: 'Glance', note: 'Default: speed and accuracy' },
  { id: 'iris.5.view', label: 'View', note: 'Best on short sentences' },
  { id: 'iris.5.gaze', label: 'Gaze', note: 'Best on long video, slowest' },
] as const;
export type IrisModel = (typeof IRIS_MODELS)[number]['id'];
export const DEFAULT_MODEL: IrisModel = 'iris.5.glance';
export const AVATAR_MODEL = 'slg.3.md';

export const isIrisModel = (value: unknown): value is IrisModel =>
  IRIS_MODELS.some((model) => model.id === value);

export type JobStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'canceled';

export interface ApiErrorBody {
  type: string;
  code: string;
  message: string;
  param?: string | null;
}

export interface Segment {
  id: string;
  start: number;
  end: number;
  text: string;
}

interface Job {
  id: string;
  status: JobStatus;
  model: string;
  created_at: number;
  started_at?: number | null;
  completed_at?: number | null;
  error?: ApiErrorBody | null;
  usage?: { input_seconds: number } | null;
}

export interface SignTranslation extends Job {
  object: 'sign.translation';
  text?: string | null;
  confidence?: number | null;
  segments?: Segment[];
}

export interface SignGeneration extends Job {
  object: 'sign.generation';
  output?: { file_id: string; url: string; expires_at: number; mime_type?: string } | null;
}

export type VideoInput = { data: string; mime_type: string } | { url: string } | { file_id: string };

/** One sanitized request and response, as shown in the API inspector. */
export interface Exchange {
  id: number;
  at: number;
  simulated: boolean;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: unknown;
  status: number | null;
  ms: number;
  responseHeaders: Record<string, string>;
  responseBody: unknown;
}

export class SignSpeakError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly requestId: string | null;
  constructor(code: string, message: string, status: number | null = null, requestId: string | null = null) {
    super(message);
    this.name = 'SignSpeakError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

const KEY_PATTERN = /s8k_[a-z]+_[A-Za-z0-9_-]+/g;
const SHOWN_HEADERS = /^(request-id|location|retry-after|idempotent-replayed|x-ratelimit-.+)$/i;

/** Removes keys, video bytes and URL signatures. Everything the inspector shows passes through here. */
export function sanitize(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    if (key === 'data') return `<base64 video, ${Math.round((value.length * 3) / 4 / 1024)} KB>`;
    if (/^https?:\/\//.test(value) && value.includes('?')) return `${value.split('?')[0]}?<signature removed>`;
    return value.replace(KEY_PATTERN, 's8k_<redacted>');
  }
  if (Array.isArray(value)) return value.map((item) => sanitize(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitize(v, k)]));
  }
  return value;
}

export interface ClientOptions {
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  /** Auth headers. Never copied into an Exchange. */
  headers?: Record<string, string>;
  simulated?: boolean;
  onExchange?: (exchange: Exchange) => void;
  requestTimeoutMs?: number;
  jobTimeoutMs?: number;
  maxRetries?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new SignSpeakError('canceled', 'Canceled.'));
    };
    if (signal?.aborted) return reject(new SignSpeakError('canceled', 'Canceled.'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

const RETRYABLE_STATUS = new Set([500, 502, 503, 504]);
let exchangeCounter = 0;

export class SignSpeakClient {
  readonly #o: Required<Omit<ClientOptions, 'onExchange'>> & Pick<ClientOptions, 'onExchange'>;

  constructor(options: ClientOptions) {
    this.#o = {
      headers: {},
      simulated: false,
      requestTimeoutMs: 60_000,
      jobTimeoutMs: 180_000,
      maxRetries: 3,
      sleep: defaultSleep,
      now: Date.now,
      ...options,
    };
  }

  /** Submit a clip, then poll until IRIS 5 finishes. Aborting also cancels the job upstream. */
  translate(
    request: { model: IrisModel; input: VideoInput; hint?: string },
    options: { signal?: AbortSignal; onStatus?: (status: JobStatus) => void } = {},
  ): Promise<SignTranslation> {
    return this.#runJob<SignTranslation>('/sign/translations', { ...request, response_format: 'json' }, options);
  }

  /** Turn an English reply into a signing-avatar video. */
  generate(
    request: { text: string; avatar?: string },
    options: { signal?: AbortSignal; onStatus?: (status: JobStatus) => void } = {},
  ): Promise<SignGeneration> {
    const body = { model: AVATAR_MODEL, input: { text: request.text }, ...(request.avatar && { avatar: request.avatar }) };
    return this.#runJob<SignGeneration>('/sign/generations', body, options);
  }

  /** Send the signer's own correction back to Sign-Speak. */
  feedback(request: { segment_id: string; rating: 'good' | 'bad'; correction?: string }): Promise<{ id: string }> {
    return this.#request('POST', '/feedback', request);
  }

  listModels(): Promise<{ data: { id: string; status: string }[] }> {
    return this.#request('GET', '/models');
  }

  async #runJob<T extends Job>(
    path: string,
    body: unknown,
    { signal, onStatus }: { signal?: AbortSignal; onStatus?: (status: JobStatus) => void },
  ): Promise<T> {
    const deadline = this.#o.now() + this.#o.jobTimeoutMs;
    let job = await this.#request<T>('POST', path, body, { signal, idempotencyKey: crypto.randomUUID() });
    const jobPath = `${path}/${encodeURIComponent(job.id)}`;
    let wait = 700;
    try {
      while (job.status === 'queued' || job.status === 'in_progress') {
        onStatus?.(job.status);
        if (this.#o.now() + wait > deadline) {
          throw new SignSpeakError('job_timeout', 'IRIS 5 took too long. Try a shorter clip or a smaller model.');
        }
        await this.#o.sleep(wait, signal);
        wait = Math.min(wait * 1.4, 3000);
        job = await this.#request<T>('GET', jobPath, undefined, { signal });
      }
    } catch (error) {
      // Leave nothing running, and billing, that nobody is waiting for.
      if (error instanceof SignSpeakError && (error.code === 'canceled' || error.code === 'job_timeout')) {
        await this.#request('POST', `${jobPath}/cancel`).catch(() => undefined);
      }
      throw error;
    }
    onStatus?.(job.status);
    if (job.status === 'completed') return job;
    throw new SignSpeakError(job.error?.code ?? job.status, job.error?.message ?? 'The job did not finish.');
  }

  async #request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    { signal, idempotencyKey }: { signal?: AbortSignal; idempotencyKey?: string } = {},
  ): Promise<T> {
    // A create without an idempotency key could bill twice, so it is never replayed.
    const mayRetry = method === 'GET' || idempotencyKey !== undefined;
    for (let attempt = 0; ; attempt += 1) {
      const canRetry = mayRetry && attempt < this.#o.maxRetries;
      const backoff = 500 * 2 ** attempt;
      let result: { response: Response; json: unknown };
      try {
        result = await this.#send(method, path, body, signal, idempotencyKey);
      } catch (error) {
        if (signal?.aborted) throw new SignSpeakError('canceled', 'Canceled.');
        if (!canRetry) {
          const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
          throw new SignSpeakError(
            timedOut ? 'timeout' : 'network_error',
            timedOut ? 'Sign-Speak did not answer in time.' : 'Could not reach Sign-Speak. Check the connection.',
          );
        }
        await this.#o.sleep(backoff, signal);
        continue;
      }
      const { response, json } = result;
      if (response.ok) return json as T;

      const error = (json as { error?: ApiErrorBody } | null)?.error;
      const code = error?.code ?? `http_${response.status}`;
      const retryable = RETRYABLE_STATUS.has(response.status) || (response.status === 429 && code !== 'quota_exceeded');
      const retryAfter = Number(response.headers.get('retry-after')) * 1000 || 0;
      if (!retryable || !canRetry || retryAfter > 30_000) {
        throw new SignSpeakError(
          code,
          error?.message ?? `Sign-Speak answered ${response.status}.`,
          response.status,
          response.headers.get('request-id'),
        );
      }
      await this.#o.sleep(Math.max(backoff, retryAfter), signal);
    }
  }

  async #send(method: string, path: string, body: unknown, signal?: AbortSignal, idempotencyKey?: string) {
    const headers: Record<string, string> = {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
    };
    const timeout = AbortSignal.timeout(this.#o.requestTimeoutMs);
    const started = this.#o.now();
    let response: Response | undefined;
    let json: unknown = null;
    try {
      response = await this.#o.fetch(`${this.#o.baseUrl}${path}`, {
        method,
        headers: { ...headers, ...this.#o.headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const text = await response.text();
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { response, json };
    } finally {
      this.#o.onExchange?.({
        id: ++exchangeCounter,
        at: started,
        simulated: this.#o.simulated,
        method,
        url: `${SIGN_SPEAK_BASE}${path}`,
        requestHeaders: { Authorization: 'Bearer <redacted>', ...headers },
        requestBody: sanitize(body) ?? null,
        status: response?.status ?? null,
        ms: Math.round(this.#o.now() - started),
        responseHeaders: Object.fromEntries([...(response?.headers ?? [])].filter(([name]) => SHOWN_HEADERS.test(name))),
        responseBody: sanitize(json),
      });
    }
  }
}

/** A runnable curl line for the exchange, with the key left as a shell variable. */
export function toCurl(exchange: Exchange): string {
  const lines = [`curl -X ${exchange.method} '${exchange.url}'`, `-H "Authorization: Bearer $SIGN_SPEAK_API_KEY"`];
  for (const [name, value] of Object.entries(exchange.requestHeaders)) {
    if (name !== 'Authorization') lines.push(`-H '${name}: ${value}'`);
  }
  if (exchange.requestBody) lines.push(`-d '${JSON.stringify(exchange.requestBody).replaceAll("'", String.raw`'\''`)}'`);
  return lines.join(' \\\n  ');
}
