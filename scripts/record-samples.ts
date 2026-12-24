/**
 * Replaces the placeholder sample clips with real signing.
 *
 *   SIGN_SPEAK_API_KEY=... npm run record-samples
 *
 * For each scenario the Sign-Speak avatar signs the script, IRIS 5 reads that
 * video back, and both the clip and the model's own words are saved. Quick
 * replies get an avatar clip each. Demo mode then plays recorded runs, labelled
 * as recorded, instead of simulated ones. Uses a few minutes of API credit.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { QUICK_REPLIES, PLACES, SCENARIOS } from '../shared/scenarios.ts';
import { DEFAULT_MODEL, SIGN_SPEAK_BASE, SignSpeakClient } from '../shared/signspeak.ts';

const key = process.env.SIGN_SPEAK_API_KEY;
if (!key) {
  console.error('Set SIGN_SPEAK_API_KEY first.');
  process.exit(1);
}
const root = new URL('../', import.meta.url);
const manifestUrl = new URL('src/recorded.json', root);
const manifest = JSON.parse(await readFile(manifestUrl, 'utf8')) as {
  scenarios: Record<string, unknown>;
  replies: Record<string, unknown>;
};
const client = new SignSpeakClient({
  baseUrl: process.env.SIGN_SPEAK_UPSTREAM ?? SIGN_SPEAK_BASE,
  fetch,
  headers: { Authorization: `Bearer ${key}` },
  jobTimeoutMs: 600_000,
});

async function sign(text: string, file: string): Promise<string> {
  const job = await client.generate({ text });
  if (!job.output) throw new Error(`No video for: ${text}`);
  const video = await fetch(job.output.url);
  if (!video.ok) throw new Error(`Download failed with ${video.status}`);
  await writeFile(new URL(`public/${file}`, root), Buffer.from(await video.arrayBuffer()));
  return job.output.url;
}
const save = () => writeFile(manifestUrl, `${JSON.stringify(manifest, null, 2)}\n`);

await mkdir(new URL('public/samples/replies/', root), { recursive: true });
for (const scenario of SCENARIOS) {
  if (manifest.scenarios[scenario.id]) continue;
  const file = `samples/${scenario.id}.mp4`;
  const url = await sign(scenario.sentences.join(' '), file);
  const run = await client.translate({ model: DEFAULT_MODEL, input: { url }, hint: PLACES[scenario.place].hint });
  manifest.scenarios[scenario.id] = {
    file, jobId: run.id, model: run.model, recordedAt: new Date().toISOString(),
    text: run.text, confidence: run.confidence, segments: run.segments,
  };
  await save();
  console.log(`${scenario.id}: ${run.text}`);
}
const replies = new Map(Object.values(QUICK_REPLIES).flat().map((reply) => [reply.id, reply.text]));
for (const [id, text] of replies) {
  if (manifest.replies[id]) continue;
  const file = `samples/replies/${id}.mp4`;
  await sign(text, file);
  manifest.replies[id] = { file };
  await save();
  console.log(`reply ${id}`);
}
