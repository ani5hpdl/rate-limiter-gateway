import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import redis from "../../redis/client";
import adminRouter from "../../routes/admin";
import { config } from "../../config";

const ADMIN_KEY = "test-admin-secret";

const app = express();
app.use(express.json());
app.use("/admin", adminRouter);

function authGet(path: string) {
    return request(app).get(path).set("x-admin-key", ADMIN_KEY);
}

function authPost(path: string, body: Record<string, unknown>) {
    return request(app).post(path).set("x-admin-key", ADMIN_KEY).send(body);
}

function authPatch(path: string, body: Record<string, unknown>) {
    return request(app).patch(path).set("x-admin-key", ADMIN_KEY).send(body);
}

function authDelete(path: string) {
    return request(app).delete(path).set("x-admin-key", ADMIN_KEY);
}

describe("Admin Routes", () => {
    const defaultKeys = { ...config.apiKeys };

    beforeAll(() => {
        process.env.ADMIN_SECRET = ADMIN_KEY;
    });

    beforeEach(async () => {
        await redis.flushall();
        config.apiKeys = { ...defaultKeys };
    });

    afterEach(() => {
        config.apiKeys = { ...defaultKeys };
    });

    // ── Summary & traffic ──────────────────────────────────────────────────

    describe("GET /admin/summary", () => {
        it("should return overview counters", async () => {
            const res = await authGet("/admin/summary");

            expect(res.status).toBe(200);
            expect(typeof res.body.keys).toBe("number");
            expect(typeof res.body.requestsThisWindow).toBe("number");
            expect(typeof res.body.blockedThisWindow).toBe("number");
            expect(typeof res.body.blockedTotal).toBe("number");
            expect(typeof res.body.activeIps).toBe("number");
            expect(typeof res.body.uptime).toBe("number");
            expect(Array.isArray(res.body.keyStats)).toBe(true);
        });
    });

    describe("GET /admin/traffic", () => {
        it("should return a series of per-window points", async () => {
            const res = await authGet("/admin/traffic?minutes=10");

            expect(res.status).toBe(200);
            expect(res.body.windowSec).toBe(60);
            expect(Array.isArray(res.body.points)).toBe(true);
            expect(res.body.points.length).toBe(10);

            for (const point of res.body.points) {
                expect(typeof point.requests).toBe("number");
                expect(typeof point.blocked).toBe("number");
                expect(typeof point.startIso).toBe("string");
            }
        });

        it("should respect the minutes parameter", async () => {
            const res = await authGet("/admin/traffic?minutes=30");
            expect(res.body.points.length).toBe(30);
        });
    });

    // ── Health ──────────────────────────────────────────────────────────────

    describe("GET /admin/health", () => {
        it("should return 200 with status info", async () => {
            const res = await request(app).get("/admin/health");

            expect(res.status).toBe(200);
            expect(res.body.status).toBe("ok");
            expect(typeof res.body.uptime).toBe("number");
            expect(typeof res.body.timestamp).toBe("string");
            expect(res.body.redis).toBe("connected");
        });
    });

    describe("Admin authentication", () => {
        it("should return 401 when x-admin-key header is missing", async () => {
            const res = await request(app).get("/admin/stats");
            expect(res.status).toBe(401);
            expect(res.body.error).toMatch(/Missing/i);
        });

        it("should return 403 when x-admin-key is wrong", async () => {
            const res = await request(app)
                .get("/admin/stats")
                .set("x-admin-key", "wrong-key");
            expect(res.status).toBe(403);
            expect(res.body.error).toBe("Forbidden");
        });

        it("should return 200 when x-admin-key is correct", async () => {
            const res = await authGet("/admin/stats");
            expect(res.status).toBe(200);
            expect(res.body).toHaveProperty("keyStats");
        });
    });

    // ── Stats ───────────────────────────────────────────────────────────────

    describe("GET /admin/stats", () => {
        it("should return keyStats and ipStats arrays", async () => {
            const res = await authGet("/admin/stats");

            expect(res.status).toBe(200);
            expect(Array.isArray(res.body.keyStats)).toBe(true);
            expect(Array.isArray(res.body.ipStats)).toBe(true);
        });

        it("should include all configured keys with correct shape", async () => {
            const res = await authGet("/admin/stats");

            for (const stat of res.body.keyStats) {
                expect(typeof stat.apiKey).toBe("string");
                expect(typeof stat.limit).toBe("number");
                expect(typeof stat.currentCount).toBe("number");
                expect(typeof stat.remaining).toBe("number");
                expect(typeof stat.windowSec).toBe("number");
            }
        });

        it("should show zero counts on a fresh window", async () => {
            const res = await authGet("/admin/stats");
            const keyAbc = res.body.keyStats.find(
                (s: { apiKey: string }) => s.apiKey === "key-abc",
            );
            expect(keyAbc).toBeDefined();
            expect(keyAbc.currentCount).toBe(0);
            expect(keyAbc.remaining).toBe(keyAbc.limit);
        });
    });

    // ── Keys CRUD ───────────────────────────────────────────────────────────

    describe("GET /admin/keys", () => {
        it("should list all configured keys", async () => {
            const res = await authGet("/admin/keys");

            expect(res.status).toBe(200);
            expect(Array.isArray(res.body.keys)).toBe(true);
            expect(res.body.keys.length).toBeGreaterThanOrEqual(1);

            for (const k of res.body.keys) {
                expect(typeof k.key).toBe("string");
                expect(typeof k.limit).toBe("number");
                expect(typeof k.windowSec).toBe("number");
            }
        });
    });

    describe("POST /admin/keys", () => {
        it("should create a new API key and return 201", async () => {
            const res = await authPost("/admin/keys", {
                key: "test-key-new",
                limit: 50,
                windowSec: 60,
            });

            expect(res.status).toBe(201);
            expect(res.body.key).toBe("test-key-new");
            expect(res.body.limit).toBe(50);
            expect(res.body.windowSec).toBe(60);

            // Verify it appears in the list
            const list = await authGet("/admin/keys");
            const found = list.body.keys.find(
                (k: { key: string }) => k.key === "test-key-new",
            );
            expect(found).toBeDefined();
        });

        it("should return 409 when the key already exists", async () => {
            await authPost("/admin/keys", {
                key: "dup-key",
                limit: 10,
                windowSec: 30,
            });

            const res = await authPost("/admin/keys", {
                key: "dup-key",
                limit: 20,
                windowSec: 60,
            });

            expect(res.status).toBe(409);
            expect(res.body.error).toMatch(/already exists/i);
        });

        it("should return 400 for invalid payload", async () => {
            const res = await authPost("/admin/keys", { key: "", limit: -1 });
            expect(res.status).toBe(400);
        });
    });

    describe("PATCH /admin/keys/:key", () => {
        it("should update an existing key", async () => {
            await authPost("/admin/keys", {
                key: "patch-target",
                limit: 10,
                windowSec: 60,
            });

            const res = await authPatch("/admin/keys/patch-target", {
                limit: 200,
            });

            expect(res.status).toBe(200);
            expect(res.body.limit).toBe(200);
            expect(res.body.windowSec).toBe(60); // unchanged
        });

        it("should return 404 for a nonexistent key", async () => {
            const res = await authPatch("/admin/keys/no-such-key", { limit: 50 });
            expect(res.status).toBe(404);
        });

        it("should return 400 for empty update body", async () => {
            await authPost("/admin/keys", {
                key: "empty-patch",
                limit: 10,
                windowSec: 60,
            });

            const res = await authPatch("/admin/keys/empty-patch", {});
            expect(res.status).toBe(400);
        });
    });

    describe("DELETE /admin/keys/:key", () => {
        it("should delete an existing key", async () => {
            await authPost("/admin/keys", {
                key: "delete-me",
                limit: 10,
                windowSec: 60,
            });

            const res = await authDelete("/admin/keys/delete-me");
            expect(res.status).toBe(200);
            expect(res.body.deleted).toBe(true);
            expect(res.body.key).toBe("delete-me");

            // Confirm it is gone
            const list = await authGet("/admin/keys");
            const found = list.body.keys.find(
                (k: { key: string }) => k.key === "delete-me",
            );
            expect(found).toBeUndefined();
        });

        it("should return 404 for a nonexistent key", async () => {
            const res = await authDelete("/admin/keys/ghost-key");
            expect(res.status).toBe(404);
        });
    });

    // ── IP stats ────────────────────────────────────────────────────────────

    describe("GET /admin/ips", () => {
        it("should return ip stats array", async () => {
            const res = await authGet("/admin/ips");
            expect(res.status).toBe(200);
            expect(Array.isArray(res.body.ips)).toBe(true);
            expect(typeof res.body.windowSec).toBe("number");
        });
    });
});
