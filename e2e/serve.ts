/** Two production-build servers for the browser tests: demo on 4801, live against the contract server on 4802. */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.ts';
import { startContractServer, TEST_KEY } from '../tests/contract-server.ts';

const staticDir = fileURLToPath(new URL('../dist', import.meta.url));
const api = await startContractServer();
for (const [port, handle] of [
  [4802, createApp({ staticDir, apiKey: TEST_KEY, upstream: api.url })],
  [4801, createApp({ staticDir })],
] as const) {
  createServer((req, res) => void handle(req, res)).listen(port, '127.0.0.1');
}
