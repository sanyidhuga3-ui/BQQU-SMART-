import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createBackendApp } from './server/app.ts';
import { ensureRuntimeSessionSecret } from './server/runtimeSecret.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

async function startServer(): Promise<void> {
  ensureRuntimeSessionSecret();
  const { app } = createBackendApp();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await import('vite');
    const viteServer = await vite.createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const distIndex = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(distIndex)) {
        res.sendFile(distIndex);
      } else {
        res.status(404).send('Production bundle not built. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`BQQU Smart server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
