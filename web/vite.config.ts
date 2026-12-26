import { createReadStream, existsSync, rmSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { TYPES } from './tools/serve.ts';

const app = fileURLToPath(new URL('../app', import.meta.url));

// The desktop host serves ../app as is. Large static files (models, wasm, the gauntlet) live in
// app/static and are never copied, so only app/index.html and app/build belong to this build.
export default defineConfig(({ command }) => {
  if (command === 'build') rmSync(`${app}/build`, { recursive: true, force: true });
  return {
    base: './',
    publicDir: false,
    plugins: [
      react(),
      {
        name: 'serve-static-assets',
        configureServer(server) {
          server.middlewares.use('/static', (req, res, next) => {
            const file = join(app, 'static', normalize(decodeURIComponent(req.url?.split('?')[0] ?? '')));
            if (!file.startsWith(join(app, 'static')) || !existsSync(file)) return next();
            res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
            createReadStream(file).pipe(res);
          });
        },
      },
    ],
    server: { port: 5317, strictPort: true, fs: { allow: ['.', app] } },
    worker: { format: 'es' },
    build: {
      outDir: app,
      emptyOutDir: false,
      assetsDir: 'build',
      target: 'es2024',
      chunkSizeWarningLimit: 900,
      reportCompressedSize: false,
    },
    test: { include: ['test/**/*.test.ts'] },
  };
});
