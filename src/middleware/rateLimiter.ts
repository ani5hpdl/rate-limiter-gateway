import { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { config } from "../config";
import redis from "../redis/client";

const luaScriptPath = path.join(__dirname,'../redis/scripts/fixedWindow.lua');
const fixedWindowScript = fs.readFileSync(luaScriptPath,'utf8');

export async function atomicRateLimiter(req: Request, res: Response, next: NextFunction) {
    const apiKey = req.headers['x-api-key'] as string;

    if(!apiKey){
        return res.status(400).json({
            error: 'Missing X-API-Key header'
        });
    }

    const clientConfig = config.apiKeys[apiKey];
    if(!clientConfig){
        return res.status(401).json({
            error: "Unauthorized API Key"
        });
    }

    const windowStart = Math.floor(Date.now() / 1000 / clientConfig.windowSec);
    const redisKey = `rate:${apiKey}:${windowStart}`;

    try{
        //Execute lua Script automatically on Redis
        const result = (await redis.eval(
            fixedWindowScript,
            1,
            redisKey,
            clientConfig.limit,
            clientConfig.windowSec
        )) as number;

        //if result is 0, it means the limit is reached

        if(result === 0){
            res.setHeader('X-RateLimit-Limit',clientConfig.limit);
            res.setHeader('X-RateLimit-Remaining',0);
            res.setHeader('Retry-After',clientConfig.windowSec)
            return res.status(429).json({
                error: "Too Many Request."
            });
        }

        //Sucess Respose Headers
        res.setHeader('X-RateLimit-Limit',clientConfig.limit);
        res.setHeader('X-RateLimit-Remaining',Math.max(0,clientConfig.limit-result));

        return next();
    }catch(err){
        console.error('Atomic rate limiter error: ',err);
        return res.status(500).json({
            error: "Internal Gateway Error."
        });
    }
}
