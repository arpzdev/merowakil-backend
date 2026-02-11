import { Hono } from 'hono';
import { checkChromaHealth } from '../services/chroma.js';

export const healthRouter = new Hono();

healthRouter.get('/', async (c) => {
  const chromaHealth = await checkChromaHealth();

  const status = chromaHealth.connected ? 'ok' : 'degraded';
  const httpStatus = chromaHealth.connected ? 200 : 503;

  return c.json(
    {
      status,
      chromadb: chromaHealth.connected ? 'connected' : 'disconnected',
      collection: chromaHealth.collection,
      documentCount: chromaHealth.documentCount,
      timestamp: new Date().toISOString(),
    },
    httpStatus,
  );
});
