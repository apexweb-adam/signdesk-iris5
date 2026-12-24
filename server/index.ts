import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

const apiKey = process.env.SIGN_SPEAK_API_KEY?.trim() || undefined;
const port = Number(process.env.PORT) || 8787;
const host = process.env.HOST || '127.0.0.1';
const handle = createApp({ apiKey, staticDir: fileURLToPath(new URL('../dist', import.meta.url)) });

createServer((req, res) => void handle(req, res)).listen(port, host, () => {
  console.log(`SignDesk: http://${host}:${port} (${apiKey ? 'live IRIS 5, server key' : 'demo mode, no server key'})`);
});
