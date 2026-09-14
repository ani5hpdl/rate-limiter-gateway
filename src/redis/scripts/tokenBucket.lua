-- KEYS[1]: The Redis rate limit key (e.g., bucket:key-abc)
-- ARGV[1]: Maximum capacity (C)
-- ARGV[2]: Refill rate per second (R)
-- ARGV[3]: Current timestamp in seconds (passed from Node.js to avoid clock skew)
-- ARGV[4]: Requested tokens (usually 1)

local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refillRate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

--Retrive current bucket state: tokens and last refill timestamp
local bucket = redis.call("HMGET",key,"tokens","lastRefill")

local tokens
local lastRefill

if not bucket[1] then 
    --If bucket doesnot exists yet, start it full
    tokens = capacity
    lastRefill = now
else
    tokens = tonumber(bucket[1])
    lastRefill = tonumber(bucket[2])
end 

--Calculate how many tokens to add based on  elapsed time 
local delta = math.max(0,now - lastRefill)
local tokensToAdd = delta * refillRate


--Update token count, capped at maximum capacity 
tokens = math.min(capacity,tokens + tokensToAdd)
lastRefill = now

if tokens < requested then
    --Not enough tokens availabe -> Reject request
    return {0, tokens}
else 
    --Subtract requested tokens and save state back to Redis
    tokens = tokens - requested
    redis.call("HMSET", key, "tokens", tokens, "lastRefill", lastRefill)

    --Set a TTL on the bucket key so it cleans itself up after a period of inactivity
    redis.call("EXPIRE", key, math.ceil(capacity / refillRate))

    --Allow request, return remaining tokens 
    return {1, tokens}
end