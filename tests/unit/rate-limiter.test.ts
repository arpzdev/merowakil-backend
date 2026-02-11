import { describe, it, expect, beforeEach } from 'vitest';
import {
  checkRateLimit,
  resetRateLimits,
} from '../../src/middleware/rate-limiter.js';

describe('Rate Limiter', () => {
  beforeEach(() => {
    resetRateLimits();
  });

  it('should allow requests under the limit', () => {
    const result = checkRateLimit('test-ip', 10);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(9);
    expect(result.limit).toBe(10);
    expect(result.retryAfterSeconds).toBe(0);
  });

  it('should track remaining requests correctly', () => {
    for (let i = 0; i < 5; i++) {
      checkRateLimit('test-ip', 10);
    }
    const result = checkRateLimit('test-ip', 10);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4); // 10 - 6 = 4
  });

  it('should block requests over the limit', () => {
    // Use up all 3 requests
    for (let i = 0; i < 3; i++) {
      const r = checkRateLimit('test-ip', 3);
      expect(r.allowed).toBe(true);
    }

    // 4th request should be blocked
    const result = checkRateLimit('test-ip', 3);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('should track different IPs independently', () => {
    // Exhaust IP-A
    for (let i = 0; i < 2; i++) {
      checkRateLimit('ip-a', 2);
    }
    const blockedA = checkRateLimit('ip-a', 2);
    expect(blockedA.allowed).toBe(false);

    // IP-B should still be allowed
    const allowedB = checkRateLimit('ip-b', 2);
    expect(allowedB.allowed).toBe(true);
  });

  it('should return retry-after in seconds', () => {
    for (let i = 0; i < 5; i++) {
      checkRateLimit('test-ip', 5);
    }

    const result = checkRateLimit('test-ip', 5);
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(result.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it('should handle limit of 1', () => {
    const first = checkRateLimit('test-ip', 1);
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(0);

    const second = checkRateLimit('test-ip', 1);
    expect(second.allowed).toBe(false);
  });

  it('should reset properly', () => {
    for (let i = 0; i < 5; i++) {
      checkRateLimit('test-ip', 5);
    }
    expect(checkRateLimit('test-ip', 5).allowed).toBe(false);

    resetRateLimits();

    expect(checkRateLimit('test-ip', 5).allowed).toBe(true);
  });
});
