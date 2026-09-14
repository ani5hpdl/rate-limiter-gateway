import Redis from "ioredis";

const redis = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL)
    : new Redis({
        host: process.env.REDIS_HOST || 'localhost',
        port: Number(process.env.REDIS_PORT) || 6379,
    });

redis.on('connect', ()=> {
    console.log('Connected to Redis Sucessfully.');
});

redis.on('error', (err)=> {
    console.log('Redis connection error:', err);
});

export default redis;