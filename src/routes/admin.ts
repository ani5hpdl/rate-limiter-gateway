import { Router, Request, Response } from "express";
import redis from "../redis/client";
import { requireAdmin } from "../middleware/adminAuth";
import {
    getAllKeys,
    getKey,
    addKey,
    updateKey,
    removeKey,
    getIpStats,
} from "../services/keyStore";
import {
    SAMPLE_WINDOW,
    getTraffic,
    getBlockedTotal,
    getCurrentWindowTraffic,
} from "../services/traffic";

const router = Router();

// ── Public routes (no auth) ────────────────────────────────────────────────

router.get("/health", async (_req: Request, res: Response) => {
    let redisStatus: "connected" | "error" = "connected";

    try {
        await redis.ping();
    } catch {
        redisStatus = "error";
    }

    res.json({
        status: "ok",
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
        redis: redisStatus,
    });
});

// ── Protected routes (require X-Admin-Key) ─────────────────────────────────

router.get("/stats", requireAdmin, async (_req: Request, res: Response) => {
    try {
        const now = Date.now();
        const keys = getAllKeys();

        const keyStats = Object.entries(keys).map(([apiKey, cfg]) => {
            const windowStart = Math.floor(now / 1000 / cfg.windowSec);
            const redisKey = `rate:key:${apiKey}:${windowStart}`;

            return redis.get(redisKey).then((countStr) => {
                const currentCount = countStr ? parseInt(countStr, 10) : 0;
                return {
                    apiKey,
                    limit: cfg.limit,
                    currentCount,
                    remaining: Math.max(0, cfg.limit - currentCount),
                    windowSec: cfg.windowSec,
                };
            });
        });

        const [resolvedKeys, ipStatsData] = await Promise.all([
            Promise.all(keyStats),
            getIpStats(),
        ]);

        res.setHeader("Cache-Control", "no-store");
        res.json({ keyStats: resolvedKeys, ipStats: ipStatsData.ips, ipLimit: ipStatsData.ipLimit });
    } catch (err) {
        console.error("[admin] Failed to fetch stats:", err);
        res.status(500).json({ error: "Failed to fetch stats" });
    }
});

router.get("/summary", requireAdmin, async (_req: Request, res: Response) => {
    try {
        const now = Date.now();
        const keys = getAllKeys();

        const keyStats = await Promise.all(
            Object.entries(keys).map(async ([apiKey, cfg]) => {
                const windowStart = Math.floor(now / 1000 / cfg.windowSec);
                const countStr = await redis.get(`rate:key:${apiKey}:${windowStart}`);
                const currentCount = countStr ? parseInt(countStr, 10) : 0;
                return {
                    apiKey,
                    limit: cfg.limit,
                    currentCount,
                    remaining: Math.max(0, cfg.limit - currentCount),
                    windowSec: cfg.windowSec,
                };
            }),
        );

        const [traffic, ipData, blockedTotal] = await Promise.all([
            getCurrentWindowTraffic(),
            getIpStats(),
            getBlockedTotal(),
        ]);

        res.setHeader("Cache-Control", "no-store");
        res.json({
            keys: Object.keys(keys).length,
            requestsThisWindow: traffic.requests,
            blockedThisWindow: traffic.blocked,
            blockedTotal,
            activeIps: ipData.ips.length,
            ipLimit: ipData.ipLimit,
            uptime: process.uptime(),
            now,
            keyStats,
        });
    } catch (err) {
        console.error("[admin] Failed to fetch summary:", err);
        res.status(500).json({ error: "Failed to fetch summary" });
    }
});

router.get("/traffic", requireAdmin, async (req: Request, res: Response) => {
    try {
        const minutesParam = req.query["minutes"];
        const minutes =
            typeof minutesParam === "string" ? parseInt(minutesParam, 10) : 10;

        const points = await getTraffic(Number.isFinite(minutes) && minutes > 0 ? minutes : 10);

        res.setHeader("Cache-Control", "no-store");
        res.json({ windowSec: SAMPLE_WINDOW, points });
    } catch (err) {
        console.error("[admin] Failed to fetch traffic:", err);
        res.status(500).json({ error: "Failed to fetch traffic" });
    }
});

router.get("/keys", requireAdmin, (_req: Request, res: Response) => {
    const keys = getAllKeys();
    const items = Object.entries(keys).map(([key, cfg]) => ({
        key,
        limit: cfg.limit,
        windowSec: cfg.windowSec,
    }));

    res.setHeader("Cache-Control", "no-store");
    res.json({ keys: items });
});

router.post("/keys", requireAdmin, async (req: Request, res: Response) => {
    try {
        const { key, limit, windowSec } = req.body as Record<string, unknown>;

        if (typeof key !== "string" || key.trim().length === 0) {
            res.status(400).json({ error: "Missing or invalid 'key' field" });
            return;
        }
        if (typeof limit !== "number" || limit <= 0 || !Number.isInteger(limit)) {
            res.status(400).json({ error: "'limit' must be a positive integer" });
            return;
        }
        if (typeof windowSec !== "number" || windowSec <= 0 || !Number.isInteger(windowSec)) {
            res.status(400).json({ error: "'windowSec' must be a positive integer" });
            return;
        }

        const created = await addKey(key, { limit, windowSec });
        if (!created) {
            res.status(409).json({ error: `API key '${key}' already exists` });
            return;
        }

        res.status(201).json({ key, limit, windowSec });
    } catch (err) {
        console.error("[admin] Failed to create key:", err);
        res.status(500).json({ error: "Failed to create key" });
    }
});

router.patch("/keys/:key", requireAdmin, async (req: Request, res: Response) => {
    const targetKey = req.params["key"] as string;
    if (!targetKey) {
        res.status(400).json({ error: "Missing key parameter" });
        return;
    }

    const { limit, windowSec } = req.body as Record<string, unknown>;
    const patch: { limit?: number; windowSec?: number } = {};

    if (limit !== undefined) {
        if (typeof limit !== "number" || limit <= 0 || !Number.isInteger(limit)) {
            res.status(400).json({ error: "'limit' must be a positive integer" });
            return;
        }
        patch.limit = limit;
    }

    if (windowSec !== undefined) {
        if (typeof windowSec !== "number" || windowSec <= 0 || !Number.isInteger(windowSec)) {
            res.status(400).json({ error: "'windowSec' must be a positive integer" });
            return;
        }
        patch.windowSec = windowSec;
    }

    if (Object.keys(patch).length === 0) {
        res.status(400).json({ error: "No valid fields to update" });
        return;
    }

    const updated = await updateKey(targetKey, patch);
    if (!updated) {
        res.status(404).json({ error: `API key '${targetKey}' not found` });
        return;
    }

    const current = getKey(targetKey)!;
    res.json({ key: targetKey, limit: current.limit, windowSec: current.windowSec });
});

router.delete("/keys/:key", requireAdmin, async (req: Request, res: Response) => {
    const targetKey = req.params["key"] as string;
    if (!targetKey) {
        res.status(400).json({ error: "Missing key parameter" });
        return;
    }

    const deleted = await removeKey(targetKey);
    if (!deleted) {
        res.status(404).json({ error: `API key '${targetKey}' not found` });
        return;
    }

    res.json({ deleted: true, key: targetKey });
});

router.get("/ips", requireAdmin, async (req: Request, res: Response) => {
    try {
        const windowSecParam = req.query["window"];
        const windowSec =
            typeof windowSecParam === "string"
                ? parseInt(windowSecParam, 10)
                : 60;

        const { ipLimit, ips } = await getIpStats(Number.isFinite(windowSec) && windowSec > 0 ? windowSec : 60);

        res.setHeader("Cache-Control", "no-store");
        res.json({ windowSec, ipLimit, ips });
    } catch (err) {
        console.error("[admin] Failed to fetch IP stats:", err);
        res.status(500).json({ error: "Failed to fetch IP stats" });
    }
});

export default router;
