// tests/unit/tokenBucket.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import redis from '../../redis/client';

const scriptPath = path.join(__dirname, '../../redis/scripts/tokenBucket.lua');
const tokenBucketScript = fs.readFileSync(scriptPath, 'utf8');

describe('Token Bucket Algorithm Unit Tests', () => {
  beforeEach(async () => {
    await redis.flushall();
  });

  it('should initialize a new bucket at full capacity and allow requests', async () => {
    const key = 'test:bucket:client-1';
    const capacity = 5;
    const refillRate = 1; // 1 token per sec
    const now = 1000;

    // Run the Lua script for the first time
    const result = (await redis.eval(
      tokenBucketScript,
      1,
      key,
      capacity,
      refillRate,
      now,
      1
    )) as [number, number];

    const allowed = result[0];
    const remainingTokens = result[1];

    expect(allowed).toBe(1); // Request allowed
    expect(remainingTokens).toBe(4); // Capacity (5) - 1 requested = 4 remaining
  });

  it('should block requests when the bucket is completely empty', async () => {
    const key = 'test:bucket:client-2';
    const capacity = 2;
    const refillRate = 1;
    const now = 1000;

    // Exhaust the bucket (Capacity = 2, request 2 tokens)
    await redis.eval(tokenBucketScript, 1, key, capacity, refillRate, now, 2);

    // Try to make a 3rd request immediately while bucket is at 0
    const result = (await redis.eval(
      tokenBucketScript,
      1,
      key,
      capacity,
      refillRate,
      now,
      1
    )) as [number, number];

    const allowed = result[0];
    expect(allowed).toBe(0); // Request denied (429)
  });
});