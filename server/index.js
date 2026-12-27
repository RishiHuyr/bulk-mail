import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config, ROOT_DIR } from './config.js';
import { db } from './db/index.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { addSseClient } from './services/events.js';
import { startQueueWorker, stopQueueWorker } from './services/queue.js';

import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import gmailRoutes from './routes/gmail.js';
import contactsRoutes from './routes/contacts.js';
import campaignsRoutes from './routes/campaigns.js';
import settingsRoutes from './routes/settings.js';
import unsubscribeRoutes from './routes/unsubscribe.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    cors({
      origin: config.isProd ? config.appUrl : [config.appUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'],
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Rate limit auth endpoints against credential stuffing
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      ok: true,
      service: 'sendcraft',
      dbClient: db.client,
      gmailOAuthConfigured: config.google.configured,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/unsubscribe', unsubscribeRoutes);
  app.use('/api/unsubscribe', unsubscribeRoutes);

  // Gmail callback is public (state-verified); status/auth-url/disconnect enforce requireAuth internally
  app.use('/api/gmail', apiLimiter, gmailRoutes);

  // Authenticated workspace APIs
  app.use('/api/dashboard', apiLimiter, requireAuth, dashboardRoutes);
  app.use('/api/contacts', apiLimiter, requireAuth, contactsRoutes);
  app.use('/api/campaigns', apiLimiter, requireAuth, campaignsRoutes);
  app.use('/api/settings', apiLimiter, requireAuth, settingsRoutes);

  // Real-time Server-Sent Events stream
  app.get('/api/events', requireAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    const remove = addSseClient(req.user.id, res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      remove();
    });
  });

  // Serve built frontend in production (or whenever client/dist exists)
  const distDir = path.join(ROOT_DIR, 'client', 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/unsubscribe')) {
        return res.sendFile(path.join(distDir, 'index.html'));
      }
      return next();
    });
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(errorHandler);
  return app;
}

// Start server only when executed directly (allows importing createApp in tests)
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT_DIR, 'server', 'index.js');

if (isMain) {
  await db.init();
  await startQueueWorker();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`\n  Sendcraft API ready on ${config.apiBaseUrl}`);
    console.log(`  Database client: ${db.client}`);
    console.log(
      `  Gmail OAuth 2.0: ${config.google.configured ? 'CONFIGURED' : 'NOT CONFIGURED (setup screen enabled)'}\n`,
    );
  });

  const shutdown = async () => {
    stopQueueWorker();
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
