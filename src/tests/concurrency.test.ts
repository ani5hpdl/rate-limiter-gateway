import { describe, it, expect, beforeEach } from "vitest";
import express from "express";
import router from "../routes/dummyApi";
import { atomicRateLimiter } from "../middleware/rateLimiter";
import request from "supertest";
import redis from "../redis/client";

const app = express();
app.set("trust proxy", 1);
app.use(express.json());
app.use("/api", atomicRateLimiter, router);

describe("Rate Limiter Concurrency Tests", () => {
  beforeEach(async () => {
    await redis.flushall();
  });

  describe("API Key Limit (atomic Lua)", () => {
    it("should enforce per-key limit atomically across concurrent requests from different IPs", async () => {
      const apiKey = "key-abc"; // limit: 100
      const totalRequests = 200;
      const allowedLimit = 100;

      // Vary X-Forwarded-For so each request hits a different IP bucket
      const promises = Array.from({ length: totalRequests }, (_, i) =>
        request(app)
          .get("/api/data")
          .set("x-api-key", apiKey)
          .set("X-Forwarded-For", `10.0.${Math.floor(i / 255)}.${(i % 255) + 1}`),
      );

      const responses = await Promise.all(promises);
      const successCount = responses.filter((r) => r.status === 200).length;
      const rateLimitedCount = responses.filter((r) => r.status === 429).length;

      console.log(`[API Key] Success: ${successCount}, Rate Limited: ${rateLimitedCount}`);
      expect(successCount).toBe(allowedLimit);
    });
  });

  describe("IP Limit (atomic Lua)", () => {
    it("should enforce per-IP limit atomically across concurrent requests", async () => {
      const apiKey = "key-abc"; // key limit 100 > IP limit 20
      const totalRequests = 50;
      const ipLimit = 20;

      // All requests originate from the same loopback IP
      const promises = Array.from({ length: totalRequests }, () =>
        request(app)
          .get("/api/data")
          .set("x-api-key", apiKey),
      );

      const responses = await Promise.all(promises);
      const successCount = responses.filter((r) => r.status === 200).length;
      const rateLimitedCount = responses.filter((r) => r.status === 429).length;

      console.log(`[IP Limit] Success: ${successCount}, Rate Limited: ${rateLimitedCount}`);
      expect(successCount).toBe(ipLimit);
    });
  });

  describe("Dual-Limit Enforcement", () => {
    it("should apply the tighter constraint under heavy concurrent load", async () => {
      const apiKey = "key-abc"; // key limit: 100, IP limit: 20
      const totalRequests = 200;
      const expectedLimit = 20; // IP limit is the bottleneck

      const promises = Array.from({ length: totalRequests }, () =>
        request(app)
          .get("/api/data")
          .set("x-api-key", apiKey),
      );

      const responses = await Promise.all(promises);
      const successCount = responses.filter((r) => r.status === 200).length;
      const rateLimitedCount = responses.filter((r) => r.status === 429).length;

      console.log(`[Dual-Limit] Success: ${successCount}, Rate Limited: ${rateLimitedCount}`);
      expect(successCount).toBe(expectedLimit);
    });
  });
});
