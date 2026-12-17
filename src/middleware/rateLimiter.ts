import { NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { config, IP_LIMIT } from "../config";
import redis from "../redis/client";
import { getSampleWindowStart } from "../services/traffic";

const luaScriptPath = path.join(__dirname,'../redis/scripts/fixedWindow.lua');
const fixedWindowScript = fs.readFileSync(luaScriptPath,'utf8');

export async function atomicRateLimiter(req: Request, res: Response, next: NextFunction) {
    const apiKey = req.headers['x-api-key'] as string;
    const clientIp = req.ip || 'unknown-ip';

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
    const keyRedisKey = `rate:key:${apiKey}:${windowStart}`;
    const ipRedisKey = `rate:ip:${clientIp}:${windowStart}`;
    const sampleWindowStart = getSampleWindowStart();
    const reqSampleKey = `sample:req:${sampleWindowStart}`;
    const blockSampleKey = `sample:block:${sampleWindowStart}`;

    try{
        //Execute lua Script automatically on Redis
        const keyResult = (await redis.eval(
            fixedWindowScript,
            3,
            keyRedisKey,
            reqSampleKey,
            blockSampleKey,
            clientConfig.limit,
            clientConfig.windowSec,
            1
        )) as number;

        //if result is 0, it means the limit is reached

        if(keyResult === 0){
            res.setHeader('X-RateLimit-Limit',clientConfig.limit);
            res.setHeader('X-RateLimit-Remaining',0);
            res.setHeader('Retry-After',clientConfig.windowSec)
            return res.status(429).json({
                error: "Too Many Request."
            });
        }

        //Execute Ip Based Rate Limit Check
        const ipResult = (await redis.eval(
            fixedWindowScript,
            3,
            ipRedisKey,
            reqSampleKey,
            blockSampleKey,
            IP_LIMIT,
            clientConfig.windowSec,
            0
        )) as number;

        if(ipResult === 0){
            res.setHeader('X-RateLimit-Limit-IP',IP_LIMIT);
            res.setHeader('X-RateLimit-Remaining-IP', 0);
            res.setHeader('Retry-After', clientConfig.windowSec);
            return res.status(429).json({ error: "Too Many Requests (IP Limit Exceeded)" });
        }

        //Sucess Respose Headers
        res.setHeader('X-RateLimit-Limit',clientConfig.limit);
        res.setHeader('X-RateLimit-Remaining',Math.max(0,clientConfig.limit-keyResult));

        res.setHeader('X-RateLimit-Limit-IP', IP_LIMIT);
        res.setHeader('X-RateLimit-Remaining-IP', Math.max(0, IP_LIMIT - ipResult));

        return next();
    }catch(err){
        console.error('Atomic rate limiter error: ',err);
        return res.status(500).json({
            error: "Internal Gateway Error."
        });
    }
}
