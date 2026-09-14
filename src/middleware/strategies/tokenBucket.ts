import path from "path";
import fs from "fs";
import { NextFunction, Request, Response } from "express";
import redis from "../../redis/client";

//Load the token bucket Lua Script
const scriptPath = path.join(__dirname, '../../redis/scripts/tokenBucket.lua');
const tokenBucketScript = fs.readFileSync(scriptPath, 'utf8');

interface TokenBucketConfig {
    capacity: number;
    refillRate: number;
}

export async function tokenBucketLimiter(
    req: Request,
    res: Response,
    next: NextFunction,
    clientConfig: TokenBucketConfig
) {
    const apiKey = req.headers['x-api-key'] as string;
    const redisKey = `bucket:${apiKey}`;
    const now = Date.now() / 1000;

    try {
        //Execute Scripts automatically 
        //Return an array: [allowed (1 or 0), remainingTokens]
        const result = (await redis.eval(
            tokenBucketScript,
            1,
            redisKey,
            clientConfig.capacity,
            clientConfig.refillRate,
            now,
            1
        )) as [number, number];

        const allowed = result[0];
        const remainingTokens = result[1];

        res.setHeader('X-RateLimit-Limit', clientConfig.capacity);
        res.setHeader('X-RateLimit-Remaining', Math.floor(remainingTokens));

        if (allowed === 0) {
            //Calculate exact second needed to wait for at least 1 token to refill
            const secondsToWait = Math.ceil((1-remainingTokens)/ clientConfig.refillRate)
            res.setHeader('Retry-After', Math.ceil(1 / clientConfig.refillRate));
            return res.status(429).json({
                error: "Too many Requests (Token Bucket Exceeded)"
            });
        }

        return next();
    } catch (err) {
        console.error("Token Bucket middleware error: ", err);
        return res.status(500).json({
            error: "Internal gateway error."
        });
    }
}