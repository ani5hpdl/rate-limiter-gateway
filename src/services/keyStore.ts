import { config, ApiKeyConfig, IP_LIMIT } from "../config";
import redis from "../redis/client";

const REDIS_HASH = "gateway:keys";
const IP_KEY_PATTERN = "rate:ip:*";

export async function loadKeysFromRedis(): Promise<void> {
    try {
        const raw = await redis.hgetall(REDIS_HASH);
        const keys = Object.keys(raw);

        if (keys.length === 0) {
            console.log("[keyStore] No keys in Redis — seeding from config defaults");
            for (const [key, cfg] of Object.entries(config.apiKeys)) {
                await redis.hset(REDIS_HASH, key, JSON.stringify(cfg));
            }
            return;
        }

        config.apiKeys = {};
        for (const [key, json] of Object.entries(raw)) {
            config.apiKeys[key] = JSON.parse(json) as ApiKeyConfig;
        }
        console.log(`[keyStore] Loaded ${keys.length} API key(s) from Redis`);
    } catch (err) {
        console.error("[keyStore] Failed to load keys from Redis — using config defaults", err);
    }
}

export async function addKey(key: string, cfg: ApiKeyConfig): Promise<boolean> {
    if (config.apiKeys[key]) {
        return false;
    }

    config.apiKeys[key] = cfg;
    await redis.hset(REDIS_HASH, key, JSON.stringify(cfg));
    return true;
}

export async function updateKey(key: string, patch: Partial<ApiKeyConfig>): Promise<boolean> {
    const existing = config.apiKeys[key];
    if (!existing) {
        return false;
    }

    const updated: ApiKeyConfig = {
        limit: patch.limit ?? existing.limit,
        windowSec: patch.windowSec ?? existing.windowSec,
    };

    config.apiKeys[key] = updated;
    await redis.hset(REDIS_HASH, key, JSON.stringify(updated));
    return true;
}

export async function removeKey(key: string): Promise<boolean> {
    if (!config.apiKeys[key]) {
        return false;
    }

    delete config.apiKeys[key];
    await redis.hdel(REDIS_HASH, key);
    return true;
}

export function getAllKeys(): Record<string, ApiKeyConfig> {
    return { ...config.apiKeys };
}

export function getKey(key: string): ApiKeyConfig | undefined {
    return config.apiKeys[key];
}

export interface IpStat {
    ip: string;
    count: number;
}

export async function getIpStats(windowSec: number = 60): Promise<{ ipLimit: number; ips: IpStat[] }> {
    const now = Math.floor(Date.now() / 1000);
    const currentWindow = Math.floor(now / windowSec);
    const prefix = "rate:ip:";
    const suffix = `:${currentWindow}`;
    const matchPattern = `${prefix}*${suffix}`;

    const seen = new Set<string>();
    const keys: string[] = [];
    let cursor = "0";

    do {
        const [nextCursor, found] = await redis.scan(cursor, "MATCH", matchPattern, "COUNT", 100);
        cursor = nextCursor;

        for (const key of found) {
            if (!seen.has(key)) {
                seen.add(key);
                keys.push(key);
            }
        }
    } while (cursor !== "0");

    if (keys.length === 0) {
        return { ipLimit: IP_LIMIT, ips: [] };
    }

    const pipeline = redis.pipeline();
    for (const key of keys) {
        pipeline.get(key);
    }
    const results = (await pipeline.exec()) ?? [];

    const ips: IpStat[] = [];
    for (let i = 0; i < keys.length; i++) {
        const entry = results[i];
        if (!entry) continue;
        const err = entry[0];
        const val = entry[1] as string | null;
        if (err) continue;

        const count = val ? parseInt(val, 10) : 0;
        if (count > 0) {
            const key = keys[i];
            if (!key) continue;
            const ip = key.slice(prefix.length, key.length - suffix.length) || "unknown";
            ips.push({ ip, count });
        }
    }

    return { ipLimit: IP_LIMIT, ips: ips.sort((a, b) => b.count - a.count).slice(0, 50) };
}
