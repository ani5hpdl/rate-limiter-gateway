import redis from "../redis/client";

const REQ_PREFIX = "sample:req:";
const BLOCK_PREFIX = "sample:block:";
const LIFETIME_BLOCKED_KEY = "gateway:blocked:total";

export const SAMPLE_WINDOW = 60;
const SAMPLE_TTL = 3 * 3600;

export function getSampleWindowStart(nowMs: number = Date.now()): number {
    return Math.floor(nowMs / 1000 / SAMPLE_WINDOW);
}

export async function getBlockedTotal(): Promise<number> {
    const val = await redis.get(LIFETIME_BLOCKED_KEY);
    return val ? parseInt(val, 10) : 0;
}

export interface TrafficPoint {
    windowStart: number;
    startIso: string;
    requests: number;
    blocked: number;
}

export async function getTraffic(minutes: number = 10): Promise<TrafficPoint[]> {
    const safeMinutes = Math.min(Math.max(1, minutes), 60);
    const numPoints = Math.min(60, Math.max(1, Math.ceil(safeMinutes / (SAMPLE_WINDOW / 60))));
    const nowWindow = getSampleWindowStart();

    const reqKeys: string[] = [];
    const blockKeys: string[] = [];
    const points: TrafficPoint[] = [];

    for (let i = numPoints - 1; i >= 0; i--) {
        const w = nowWindow - i;
        reqKeys.push(`${REQ_PREFIX}${w}`);
        blockKeys.push(`${BLOCK_PREFIX}${w}`);
        points.push({
            windowStart: w,
            startIso: new Date(w * SAMPLE_WINDOW * 1000).toISOString(),
            requests: 0,
            blocked: 0,
        });
    }

    const results = await redis.mget(...reqKeys, ...blockKeys);
    for (let i = 0; i < numPoints; i++) {
        const point = points[i];
        if (!point) continue;
        const reqVal = results[i] as string | null;
        point.requests = reqVal ? parseInt(reqVal, 10) : 0;
        const blkVal = results[numPoints + i] as string | null;
        point.blocked = blkVal ? parseInt(blkVal, 10) : 0;
    }

    return points;
}

export async function getCurrentWindowTraffic(): Promise<{ requests: number; blocked: number }> {
    const windowStart = getSampleWindowStart();
    const results = await redis.mget(`${REQ_PREFIX}${windowStart}`, `${BLOCK_PREFIX}${windowStart}`);

    return {
        requests: results[0] ? parseInt(results[0], 10) : 0,
        blocked: results[1] ? parseInt(results[1], 10) : 0,
    };
}