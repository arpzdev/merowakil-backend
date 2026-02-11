import { Hono } from 'hono';
import { z } from 'zod';
import { appConfig } from '../config/index.js';
import { checkRateLimit } from '../middleware/rate-limiter.js';
import { generatePdf } from '../services/pdf.js';

const exportRequestSchema = z.object({
  content: z.string().min(1, 'Content cannot be empty'),
  query: z.string().min(1, 'Query cannot be empty'),
  metadata: z.object({
    caseIds: z.array(z.string()),
    sources: z.array(
      z.object({
        caseId: z.string(),
        sourceUrl: z.string(),
        decisionDateBs: z.string(),
        decisionDateAd: z.string(),
        distance: z.number(),
      }),
    ),
    totalChunksUsed: z.number(),
    queryTimeMs: z.number(),
  }),
});

export const exportRouter = new Hono();

exportRouter.post('/pdf', async (c) => {
  // ── Rate Limiting ──
  const clientIp =
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'unknown';

  const rateLimit = checkRateLimit(
    `export:${clientIp}`,
    appConfig.RATE_LIMIT_EXPORT,
  );

  c.header('X-RateLimit-Limit', String(rateLimit.limit));
  c.header('X-RateLimit-Remaining', String(rateLimit.remaining));

  if (!rateLimit.allowed) {
    c.header('Retry-After', String(rateLimit.retryAfterSeconds));
    return c.json(
      {
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: `Too many requests. Please try again in ${rateLimit.retryAfterSeconds} seconds.`,
          retryAfter: rateLimit.retryAfterSeconds,
        },
      },
      429,
    );
  }

  // ── Validation ──
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid JSON in request body',
        },
      },
      400,
    );
  }

  const parsed = exportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues
            .map((i) => `${i.path.join('.')}: ${i.message}`)
            .join('; '),
        },
      },
      400,
    );
  }

  try {
    const pdfBuffer = await generatePdf(parsed.data);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    c.header('Content-Type', 'application/pdf');
    c.header(
      'Content-Disposition',
      `attachment; filename="mero-wakil-report-${timestamp}.pdf"`,
    );
    c.header('Content-Length', String(pdfBuffer.length));

    return c.body(pdfBuffer as unknown as ArrayBuffer);
  } catch (error) {
    console.error('PDF generation error:', error);
    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Failed to generate PDF. Please try again.',
        },
      },
      500,
    );
  }
});
