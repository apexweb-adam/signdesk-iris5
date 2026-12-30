// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { LIVE_TEXT, TEST_KEY } from './contract-server.ts';

const sent: string[] = [];

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  sent.length = 0;
  vi.stubGlobal('BroadcastChannel', class { postMessage(message: unknown) { sent.push(JSON.stringify(message)); } close() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const staff = () => within(screen.getByRole('region', { name: /pharmacist|front desk|station/i }));
const noServer = () => vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 404 })));

it('demo: sample, check, approve, reply, answer', async () => {
  noServer();
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: /refill before it runs out/i }));
  await screen.findByRole('heading', { name: 'Is this what you signed?' }, { timeout: 8000 });
  // The bundled samples carry a recorded IRIS 5 run, labelled as recorded, never as live.
  expect(screen.getAllByText(/Recorded IRIS 5 run/).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Translated by IRIS 5/)).toBeNull();
  expect(staff().queryByText(/lisinopril/)).toBeNull();

  await user.click(screen.getByRole('button', { name: /fix line 3/i }));
  const line = screen.getByRole('textbox', { name: 'Line 3' });
  await user.clear(line);
  await user.type(line, 'I have one pill left.{Enter}');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /fix line 3/i }));
  await user.click(screen.getByRole('button', { name: 'Yes, show staff' }));

  expect(staff().getByRole('heading', { name: 'Refill or supply' })).toBeTruthy();
  expect(staff().getByText(/pill left/, { selector: 'q' })).toBeTruthy();
  await user.type(staff().getByRole('textbox'), 'We will call your name.');
  expect(staff().getByText(/relies on hearing/)).toBeTruthy();
  await user.clear(staff().getByRole('textbox'));
  await user.click(staff().getByRole('button', { name: /ready in 20 minutes/ }));

  const customer = within(screen.getByRole('region', { name: 'Customer' }));
  expect(customer.getAllByText('Your refill will be ready in 20 minutes.').length).toBeGreaterThan(0);
  await user.click(customer.getByRole('button', { name: 'Yes' }));
  // The second screen gets the reply and nothing the customer said.
  expect(sent.join()).toContain('ready in 20 minutes');
  expect(sent.join()).not.toMatch(/lisinopril|penicillin|entries/);
  expect(staff().getByRole('heading', { name: 'Refill or supply' })).toBeTruthy();
}, 20_000);

it('demo: says so instead of inventing a translation for a real clip', async () => {
  noServer();
  const user = userEvent.setup();
  render(<App />);
  vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['video'], { type: 'video/mp4' }) })));
  await user.click(screen.getByRole('button', { name: /reading with my daughter/i }));
  expect(await screen.findByRole('heading', { name: 'This clip needs live IRIS 5' })).toBeTruthy();
});

it('live: checks a key, signs the sample, reads it back, and shares fixes only when asked', async () => {
  const calls: { url: string; body: any; headers: Record<string, string> }[] = [];
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'request-id': 'req_1' } });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url.endsWith('/api/config')) return json({ app: 'signdesk', serverKey: false });
    if (url.includes('samples/')) return new Response(new Blob(['video'], { type: 'video/mp4' }), { headers: { 'content-type': 'video/mp4' } });
    if (url.endsWith('/models')) return json({ data: [] });
    if (url.endsWith('/feedback')) return json({ id: 'fb' }, 201);
    if (url.includes('/sign/generations')) return json({ id: 'slggen_1', status: 'completed', model: 'slg.3.md', output: { file_id: 'f', url: 'https://media.example/a.mp4?sig=1', expires_at: 1 } }, 202);
    return json({ id: 'slrtx_1', status: 'completed', model: 'iris.5.glance', text: LIVE_TEXT, segments: LIVE_TEXT.split(/(?<=\.)\s/).map((text, i) => ({ id: `seg_${i}`, start: i, end: i + 1, text })) }, 202);
  }));
  const user = userEvent.setup();
  render(<App />);
  await waitFor(() => expect(calls).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: /demo: add a key/i }));
  await user.type(await screen.findByLabelText('Sign-Speak API key'), TEST_KEY);
  await user.click(screen.getByRole('button', { name: 'Check and turn on' }));
  await screen.findByRole('button', { name: 'Live IRIS 5' });

  await user.click(screen.getByRole('button', { name: /refill before it runs out/i }));
  await screen.findByRole('heading', { name: 'Is this what you signed?' });
  const translation = calls.find((call) => call.url.endsWith('/sign/translations'))!;
  // A recorded sample is already avatar signing, so live mode translates that clip and spends no generation.
  expect(translation.body).toMatchObject({ model: 'iris.5.glance', input: { mime_type: 'video/mp4' } });
  expect(typeof translation.body.input.data).toBe('string');
  expect(calls.some((call) => call.url.endsWith('/sign/generations'))).toBe(false);
  expect(translation.headers['x-signspeak-key']).toBe(TEST_KEY);

  await user.click(screen.getByRole('button', { name: /fix line 2/i }));
  await user.type(screen.getByRole('textbox', { name: 'Line 2' }), ' Thanks.{Enter}');
  await user.click(screen.getByRole('checkbox', { name: /send my fixes/i }));
  await user.click(screen.getByRole('button', { name: 'Yes, show staff' }));
  await waitFor(() => expect(calls.filter((call) => call.url.endsWith('/feedback')).map((call) => call.body)).toEqual([
    { segment_id: 'seg_1', rating: 'bad', correction: 'I have one pill left. Thanks.' },
  ]));
  expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).toBe('{}{}');
  expect(document.body.innerHTML).not.toContain(TEST_KEY);
}, 20_000);
