local current = redis.call("GET", KEYS[1])
local allowedLimit = tonumber(ARGV[1])
local windowSec = tonumber(ARGV[2])
local sampleMode = tonumber(ARGV[3])
local reqKey = KEYS[2]
local blockKey = KEYS[3]

local function bump(key)
    local n = redis.call("INCR", key)
    if n == 1 then
        redis.call("EXPIRE", key, 3 * 3600)
    end
end

if sampleMode == 1 and reqKey then bump(reqKey) end

if current and tonumber(current) >= allowedLimit then
    if blockKey then bump(blockKey) end
    return 0
else
    local newCount = redis.call("INCR", KEYS[1])
    if newCount == 1 then
        redis.call("EXPIRE", KEYS[1], windowSec)
    end
    return newCount
end