local current = redis.call("GET",KEYS[1])
local allowedLimit = tonumber(ARGV[1])
local windowSec = tonumber(ARGV[2])

if current and tonumber(current) >= allowedLimit then
    --Limit exceeded
    return 0
else 
    --Increament the Counter
    local newCount = redis.call("INCR",KEYS[1])
    --If this was the first request in the window, set the TTL expiration
    if newCount == 1 then
        redis.call("EXPIRE",KEYS[1],windowSec)
    end
    --Return the current updated count
    return newCount
end