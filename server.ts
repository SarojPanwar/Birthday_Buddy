import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './src/server/routes.ts';
import {
  processDueReminders,
  startReminderScheduler,
  stopReminderScheduler,
} from './src/server/services/scheduler.ts';
import {
  runCronTestNotification,
  runDailyBirthdayPushCron,
} from './src/server/services/birthdayCronService.ts';
import { closeMongoClient } from './src/server/db/mongo.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');
const PORT = Number(process.env['PORT'] || 3000);
const isProduction =
  process.env['NODE_ENV'] === 'production' || path.basename(__filename) === 'server.js';

function verifyCronSecret(req: express.Request): boolean {
  const expected = (process.env['CRON_SECRET'] || '').trim();
  if (!expected) return false;
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  const headerSecret = typeof req.headers['x-cron-secret'] === 'string'
    ? req.headers['x-cron-secret'].trim()
    : '';
  const provided = bearer || headerSecret;
  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function verifyBearerCronSecret(req: express.Request): boolean {
  const expected = (process.env['CRON_SECRET'] || '').trim();
  if (!expected) return false;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const provided = authHeader.slice('Bearer '.length).trim();
  if (!provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function isCardUploadRoute(req: express.Request): boolean {
  if (req.method === 'POST' && req.path === '/api/cards') return true;
  if (req.method === 'PUT' && /^\/api\/cards\/\d+$/.test(req.path)) return true;
  return false;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers (relaxed COOP/COEP/frameguard so AI Studio iframe preview and Maps tiles work)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: false,
    }),
  );

  // Global default JSON body limit (200kb). Larger 3mb body parsing runs ONLY on
  // authenticated POST/PUT /api/cards routes inside apiRouter after requireAuth.
  const defaultJsonParser = express.json({ limit: '200kb' });
  app.use((req, res, next) => {
    if (isCardUploadRoute(req)) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  // Global API rate limit
  const apiRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      req.path === '/health' ||
      req.path === '/cron/run' ||
      req.path === '/cron/send-birthdays' ||
      req.path === '/cron/test-notification',
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  });
  app.use('/api', apiRateLimiter);

  const cronRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many cron trigger attempts.' },
  });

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

  // External cron trigger for sleeping hosts (protected by CRON_SECRET)
  app.post('/api/cron/run', cronRateLimiter, async (req, res) => {
    if (!(process.env['CRON_SECRET'] || '').trim()) {
      res.status(503).json({ error: 'Cron trigger is not configured (missing CRON_SECRET).' });
      return;
    }
    if (!verifyCronSecret(req)) {
      res.status(401).json({ error: 'Unauthorized: Invalid cron secret.' });
      return;
    }
    try {
      const summary = await processDueReminders(new Date());
      res.json({ ok: true, summary });
    } catch (err) {
      console.error('POST /api/cron/run failed:', err);
      res.status(500).json({ error: 'Scheduler run failed.' });
    }
  });

  // Daily birthday push cron (Asia/Kolkata) — strictly requires Authorization: Bearer CRON_SECRET
  app.post('/api/cron/send-birthdays', cronRateLimiter, async (req, res) => {
    if (!verifyBearerCronSecret(req)) {
      res.status(401).json({ error: 'Unauthorized: Invalid or missing bearer token.' });
      return;
    }
    try {
      const summary = await runDailyBirthdayPushCron(new Date());
      res.json({ ok: true, summary });
    } catch (err) {
      console.error('[cron:send-birthdays] unhandled error:', err);
      res.status(500).json({ error: 'Birthday notification cron failed.' });
    }
  });

  // Manual push test endpoint — strictly requires Authorization: Bearer CRON_SECRET (no UI button)
  app.post('/api/cron/test-notification', cronRateLimiter, async (req, res) => {
    if (!verifyBearerCronSecret(req)) {
      res.status(401).json({ error: 'Unauthorized: Invalid or missing bearer token.' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        email?: unknown;
        userId?: unknown;
        title?: unknown;
        body?: unknown;
      };
      const summary = await runCronTestNotification({
        email: typeof body.email === 'string' ? body.email : undefined,
        userId: typeof body.userId === 'number' ? body.userId : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        body: typeof body.body === 'string' ? body.body : undefined,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      console.error('[cron:test-notification] unhandled error:', err);
      res.status(500).json({ error: 'Test notification failed.' });
    }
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
    console.log(
      `Birthday Buddy server (${isProduction ? 'production' : 'development'}) running on http://0.0.0.0:${PORT}`,
    );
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
