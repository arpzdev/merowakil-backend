import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { serve } from '@hono/node-server';
import { appConfig } from './config/index.js';
import { chatRouter } from './routes/chat.js';
import { exportRouter } from './routes/export.js';
import { healthRouter } from './routes/health.js';

const app = new Hono();

// ── Global Middleware ──
app.use('*', logger());
app.use(
  '*',
  cors({
    origin: appConfig.CORS_ORIGINS.split(',').map((o) => o.trim()),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    exposeHeaders: [
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'Retry-After',
    ],
    maxAge: 86400,
  }),
);

// ── Routes ──
app.route('/api/chat', chatRouter);
app.route('/api/export', exportRouter);
app.route('/api/health', healthRouter);

// ── Root ──
app.get('/', (c) => {
  return c.json({
    name: 'Mero Wakil API',
    version: '1.0.0',
    description: 'AI-powered Nepali legal research assistant',
    endpoints: {
      chat: 'POST /api/chat',
      export: 'POST /api/export/pdf',
      health: 'GET /api/health',
    },
  });
});

// ── 404 Handler ──
app.notFound((c) => {
  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: `Route ${c.req.method} ${c.req.path} not found`,
      },
    },
    404,
  );
});

// ── Global Error Handler ──
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
      },
    },
    500,
  );
});

// ── Start Server ──
console.log(`
  ╔══════════════════════════════════════╗
  ║         Mero Wakil API Server        ║
  ║   AI-Powered Legal Research (Nepal)  ║
  ╠══════════════════════════════════════╣
  ║  Port:     ${String(appConfig.PORT).padEnd(24)}║
  ║  Env:      ${appConfig.NODE_ENV.padEnd(24)}║
  ║  Provider: ${appConfig.LLM_PROVIDER.padEnd(24)}║
  ║  Model:    ${appConfig.LLM_MODEL.padEnd(24)}║
  ║  ChromaDB: ${appConfig.CHROMA_URL.padEnd(24)}║
  ╚══════════════════════════════════════╝
`);

serve({
  fetch: app.fetch,
  port: appConfig.PORT,
});

export { app };
