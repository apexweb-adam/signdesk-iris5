import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { createApp } from './server/app.ts';

const backend = (apiKey?: string): Plugin => ({
  name: 'signdesk-backend',
  configureServer(server) {
    const handle = createApp({ apiKey });
    server.middlewares.use((req, res, next) => {
      void handle(req, res).then((handled) => handled || next());
    });
  },
});

/** Build only: the dev server needs inline scripts. */
const csp = (): Plugin => ({
  name: 'signdesk-csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: "default-src 'self'; connect-src 'self' https://api.sign-speak.com; media-src 'self' blob: https:; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
    },
  }],
});

export default defineConfig(({ mode, isSsrBuild }) => ({
  // Relative, so the same build works at a domain root and under a GitHub Pages path.
  base: './',
  plugins: [react(), csp(), backend(loadEnv(mode, process.cwd(), 'SIGN_SPEAK_').SIGN_SPEAK_API_KEY)],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2022', copyPublicDir: !isSsrBuild },
  test: { include: ['tests/**/*.test.{ts,tsx}'], environment: 'node', restoreMocks: true },
}));
