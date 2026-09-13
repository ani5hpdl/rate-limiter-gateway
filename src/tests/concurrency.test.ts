// tests/concurrency.test.ts
import { describe, it, expect, beforeAll } from "vitest";
import express from "express";
import router from "../routes/dummyApi";
import { naiveFixedWindowLimiter } from "../middleware/rateLimiter";
import request from "supertest";
import redis from "../redis/client";

// Set up a test express app
const app = express();
app.use(express.json());
app.use("/api", naiveFixedWindowLimiter, router);

describe("Rate Limiter Concurrency Test (Naive Implementation)", () => {
  const apiKey = "key-abc"; // Configured for limit: 100 in config.ts

  beforeAll(async () => {
    // Flush Redis to start with a clean state for this window
    await redis.flushall();
  });

  it("should fail under heavy concurrent load due to race conditions", async () => {
    const totalRequests = 200;
    const allowedLimit = 100; // As per config for 'key-abc'

    // Fire 200 requests concurrently using Promise.all (NOT sequential loops)
    const promises = Array.from({ length: totalRequests }, () =>
      request(app).get("/api/data").set("x-api-key", apiKey),
    );

    const responses = await Promise.all(promises);

    // Count how many succeeded (200 OK) vs how many were blocked (429 Too Many Requests)
    const successCount = responses.filter((res) => res.status === 200).length;
    const rateLimitedCount = responses.filter(
      (res) => res.status === 429,
    ).length;

    console.log(
      `Results -> Success: ${successCount}, Rate Limited: ${rateLimitedCount}`,
    );

    // THE EXPECTATION FOR A CORRECT LIMITER:
    // Exactly 100 should succeed, and 100 should be blocked.
    // THE REALITY OF THE NAIVE LIMITER:
    // Success count will likely be 101 or higher because of the race condition!
    expect(successCount).toBe(allowedLimit);
  });
});
