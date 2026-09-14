// tests/unit/fixedWindow.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import redis from '../../redis/client';

describe('Fixed Window Rate Limiter Unit Tests', () => {
  beforeEach(async () => {
    await redis.flushall();
  });

  it('should correctly increment counts within a window', async () => {
    const key = 'test:rate:key-abc:1000';
    
    // Simulate first hits
    const count1 = await redis.incr(key);
    expect(count1).toBe(1);

    const count2 = await redis.incr(key);
    expect(count2).toBe(2);
  });

  it('should enforce expiration (TTL) on the key', async () => {
    const key = 'test:rate:key-ttl:1000';
    const windowSec = 10;

    await redis.incr(key);
    await redis.expire(key, windowSec);

    const ttl = await redis.ttl(key);
    // TTL should be roughly equal to windowSec (allowing 1-2s variance)
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(windowSec);
  });
});