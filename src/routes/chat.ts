import { Hono } from 'hono';
import { z } from 'zod';
import { stream } from 'hono/streaming';
import { appConfig } from '../config/index.js';
import { checkRateLimit } from '../middleware/rate-limiter.js';
import { executeRagPipeline } from '../services/rag.js';

const chatRequestSchema = z.object({
  message: z
    .string()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message too long (max 2000 characters)'),
  topK: z.number().int().min(1).max(50).optional(),
  threshold: z.number().min(0).max(2).optional(),
});

export const chatRouter = new Hono();

chatRouter.post('/', async (c) => {
  // ── Rate Limiting ──
  const clientIp =
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'unknown';

  const rateLimit = checkRateLimit(
    `chat:${clientIp}`,
    appConfig.RATE_LIMIT_CHAT,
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

  const parsed = chatRequestSchema.safeParse(body);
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

  const { message, topK, threshold } = parsed.data;

  // ── Execute RAG Pipeline ──
  try {
    const ragResult = await executeRagPipeline(
      message,
      topK ?? appConfig.TOP_K,
      threshold ?? appConfig.SIMILARITY_THRESHOLD,
    );

    // Set SSE headers
    c.header('Content-Type', 'text/event-stream');
    c.header('Cache-Control', 'no-cache');
    c.header('Connection', 'keep-alive');
    c.header('X-Accel-Buffering', 'no');

    return stream(c, async (s) => {
      try {
        // Send metadata first so the client has it regardless of LLM outcome
        await s.write(
          `data: ${JSON.stringify({ type: 'metadata', metadata: ragResult.metadata })}\n\n`,
        );

        if (ragResult.hasResults && ragResult.aiResult) {
          // Stream text from LLM
          let receivedText = false;
          for await (const chunk of ragResult.aiResult.textStream) {
            receivedText = true;
            await s.write(
              `data: ${JSON.stringify({ type: 'text-delta', textDelta: chunk })}\n\n`,
            );
          }

          // If the stream completed but yielded nothing, the LLM likely errored silently
          if (!receivedText) {
            throw new Error('LLM stream completed without generating any text');
          }
        } else if (ragResult.noResultsText) {
          // No results — stream the pre-built message word by word
          const words = ragResult.noResultsText.split(' ');
          for (const word of words) {
            await s.write(
              `data: ${JSON.stringify({ type: 'text-delta', textDelta: word + ' ' })}\n\n`,
            );
          }
        }

        await s.write(
          `data: ${JSON.stringify({ type: 'finish' })}\n\n`,
        );
        await s.write('data: [DONE]\n\n');
      } catch (streamError) {
        console.error('Stream error:', streamError);
        await s.write(
          `data: ${JSON.stringify({ type: 'error', error: { code: 'LLM_ERROR', message: 'An error occurred while generating the response.' } })}\n\n`,
        );
        await s.write('data: [DONE]\n\n');
      }
    });
  } catch (error) {
    console.error('RAG pipeline error:', error);

    // Determine error type
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';

    if (errorMessage.includes('ChromaDB') || errorMessage.includes('ECONNREFUSED')) {
      return c.json(
        {
          error: {
            code: 'CHROMA_UNAVAILABLE',
            message:
              'The case database is temporarily unavailable. Please try again later.',
          },
        },
        503,
      );
    }

    return c.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred. Please try again.',
        },
      },
      500,
    );
  }
});
