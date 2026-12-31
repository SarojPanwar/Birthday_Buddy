import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './src/server/routes.ts';
import { startReminderScheduler, stopReminderScheduler } from './src/server/services/scheduler.ts';
import { closeMongoClient } from './src/server/db/mongo.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  // Ensure Service Worker is never stale-cached and has full root scope
  app.get('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    next();
  });

  // Health endpoint for platform readiness checks
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Mount Birthday Buddy REST API
  app.use('/api', apiRouter);

  // Guarantee unmatched /api/* requests never fall through to SPA index.html or Express HTML 404
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // Guarantee JSON errors (including express.json SyntaxError / 413 payload errors) on /api/*
  app.use(
    (
      err: { status?: number; statusCode?: number; type?: string; message?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (req.originalUrl.startsWith('/api')) {
        if (err.type === 'entity.parse.failed') {
          res.status(400).json({ error: 'Invalid JSON request body.' });
          return;
        }
        if (err.type === 'entity.too.large') {
          res.status(413).json({ error: 'Request payload is too large.' });
          return;
        }
        const status = Number(err.status || err.statusCode) || 500;
        console.error(`API error on ${req.method} ${req.originalUrl}:`, err);
        res.status(status >= 400 && status < 600 ? status : 500).json({
          error: status >= 500 ? 'Internal server error.' : err.message || 'Request failed.',
        });
        return;
      }
      next(err);
    },
  );

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Birthday Buddy server running on http://0.0.0.0:${PORT}`);
    startReminderScheduler();
  });

  const shutdown = () => {
    stopReminderScheduler();
    void closeMongoClient();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Birthday Buddy server:', err);
  process.exit(1);
});
