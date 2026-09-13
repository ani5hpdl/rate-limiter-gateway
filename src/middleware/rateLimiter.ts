import { NextFunction, Request, Response } from "express";
import { config } from "../config";
import redis from "../redis/client";

export const naiveFixedWindowLimiter = async (req: Request, res: Response, next: NextFunction) => {
    const apiKey = req.headers['x-api-key'] as string;

    if (!apiKey) { //Validate API Key Presence
        return res.status(400).json({
            error: 'Missing x-api-key header.'
        });
    }

    const keyConfig = config.apiKeys[apiKey]; //Validate API Key validity
    if (!keyConfig) {
        return res.status(401).json({
            error: 'Unauthorized API Key.'
        });
    }

    const { limit, windowSec } = keyConfig;

    //Create a window key based on current epoch time divided by window size
    const windowTimestamp = Math.floor(Date.now() / 1000 / windowSec);
    const redisKey = `rate-limit:${apiKey}:${windowTimestamp}`;

    try {
        // THE NAIVE RACE CONDITION BLOCK
        //Step-1: Read Current count
        const currentCountStr = await redis.get(redisKey);
        const currentCount = currentCountStr ? parseInt(currentCountStr, 10) : 0;

        //Step-2: Check limit in memory
        if (currentCount >= limit) {
            return res.status(429).json({
                error: 'Too many Requests',
                message: 'Rate limit exceeded.'
            });
        }

        //Step-3: Increament count and set expiration if it's a new key 
        //NOTE: These are seprate operations from the GET above!
        await redis.incr(redisKey);
        if (currentCount === 0) {
            await redis.expire(redisKey, windowSec);
        }

        next();
    } catch (err) {
        console.error('Rate Limiter error', err);
        return res.status(500).json({
            error: "Internal server error in rate limiter"
        });
    }
};