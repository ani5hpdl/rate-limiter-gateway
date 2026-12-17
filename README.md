<div align="center">

# Rate-Limiter-Gateway

### A Redis-backed API rate-limiting gateway that stays **correct under concurrent load**

Distributed rate limiting for Node.js/Express. Every request's limit check and counter increment run inside a single **atomic Lua script on Redis**, so the gateway enforces exact limits no matter how many replicas serve traffic — no locks, no races, no shared process state.

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Vitest](https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)
[![Benchmarked](https://img.shields.io/badge/benchmarked-autocannon-6E9F18)](https://github.com/mcollina/autocannon)
[![Deployed](https://img.shields.io/badge/deployed-Railway-7e3ab4?logo=railway&logoColor=white)](https://ratelimiter.anishpoudel635.com.np)

**Live demo:** https://ratelimiter.anishpoudel635.com.np

</div>

---

## Table of Contents

- [Highlights](#highlights)
- [Architecture](#architecture)
- [The Race Condition This Project Solves](#the-race-condition-this-project-solves)
- [Rate-Limiting Strategies](#rate-limiting-strategies)
- [API Reference](#api-reference)
- [Performance](#performance)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Testing](#testing)
- [Project Structure](#project-structure)
- [Design Decisions](#design-decisions)
- [Deployment](#deployment)
- [At Larger Scale](#at-larger-scale)

---

## Highlights

A working **distributed rate limiter** that started as a naive counter, grew a race condition, and was fixed with atomic Redis scripting. It demonstrates:

- **Concurrency correctness** — a 200-request parallel test against a limit of 100 returns *exactly* 100 successes and 100 `429`s, every run. Counting logic lives inside Lua scripts that Redis executes atomically, so check-and-increment can never interleave.
- **Two production rate-limiting algorithms** — fixed window (active) and token bucket (implemented, swappable), both as atomic Lua scripts.
- **Gateway behavior** — per-key policy lookup, `400`/`401` auth-style failures, `429` with standard `X-RateLimit-*` + `Retry-After` headers, and forwarding to the backend.
- **Real load testing** — autocannon benchmarks (~6.5k req/s at +0.5 ms p50 overhead, 0 errors across 72k requests) and a CI-friendly Vitest suite with a `flushall`-isolated concurrency regression test.
- **Multi-instance ready** — all state lives in Redis keyed by API key; any number of gateway replicas share the same enforced limits with no coordination needed.

---

## Architecture

![Architecture](assets/img/architecture.svg)

**Request lifecycle**

1. Client sends `GET /api/data` with the `x-api-key` header.
2. The gateway validates the key — `400` if missing, `401` if unknown (`src/middleware/rateLimiter.ts`).
3. It derives a window key (`rate:<key>:<windowStart>`) and calls `redis.eval()` with the fixed-window Lua script (`src/redis/scripts/fixedWindow.lua`).
4. Redis runs the script **atomically**: read current count → check the limit → `INCR` → `EXPIRE` — all as one uninterruptible unit, then returns the new count.
5. Count `0` (over limit) → respond `429` with `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, and `Retry-After`. Otherwise → `next()` forwards to the backend and success headers are attached.

Redis is the single source of truth for counters, so the gateway itself stays **stateless** — horizontal scaling is free as long as every instance points at the same Redis.

---

## The Race Condition This Project Solves

The first version of the limiter was **check-then-act** — three separate Redis round-trips with `await`s in between:

```ts
const currentCountStr = await redis.get(redisKey);  // 1. read count
if (currentCount >= limit) { return res.status(429); }
await redis.incr(redisKey);                          // 3. increment
```

Every `await` yields the event loop, so two concurrent requests can both read `0`, both pass the check, and both `INCR`. The limit leaks. A concurrency test firing **200 requests in parallel** against a 100-request limit exposed it immediately — success counts drifted well above 100, landing anywhere up to 200 depending on timing:

```
Results -> Success: 152, Rate Limited: 48
AssertionError: expected 152 to be 100
```

### The fix: one atomic Lua script

Redis executes Lua scripts on a single thread without yielding mid-script, so the read–check–increment sequence became a single indivisible operation:

```lua
-- src/redis/scripts/fixedWindow.lua
local current = redis.call("GET", KEYS[1])
local allowedLimit = tonumber(ARGV[1])

if current and tonumber(current) >= allowedLimit then
    return 0                            -- over limit -> reject
else
    local newCount = redis.call("INCR", KEYS[1])
    if newCount == 1 then
        redis.call("EXPIRE", KEYS[1], ARGV[2])  -- first request sets TTL
    end
    return newCount                     -- current updated count
end
```

The exact same 200-vs-100 test now passes **deterministically** — the gateway's true result, not an expectation:

```
Results -> Success: 100, Rate Limited: 100

 Test Files  1 passed (1)
      Tests  1 passed (1)
```

The token-bucket strategy (below) uses the same pattern — `HMGET` → compute refill → `HMSET` → `EXPIRE` inside one script — so it inherits the identical guarantee.

> **Why not distributed locks or a `MULTI`/`WATCH` transaction?** Lua is simpler and cheaper: one round trip, no watch/retry loops, and it extends cleanly to Redis Cluster (every script here touches exactly one key). `MULTI`/`WATCH` would need an optimistic-retry layer for the "increment and check" pattern; Lua removes that whole class of complexity.

---

## Rate-Limiting Strategies

Two algorithms are implemented as atomic Lua scripts. The gateway currently serves **fixed window**; token bucket is ready to mount.

### Fixed Window — `src/redis/scripts/fixedWindow.lua`
Time is sliced into fixed windows (`windowStart = floor(now / windowSec)`). Each window gets its own Redis key that expires when the window ends.
- **Pros:** minimal state (one string + TTL), one `INCR` + one `EXPIRE`, trivial to reason about, well-suited to coarse per-minute/hour quotas.
- **Cons:** allows a **boundary burst** — a client can use the full limit at the end of one window and again at the start of the next, roughly 2× the limit back-to-back.

### Token Bucket — `src/redis/scripts/tokenBucket.lua`
Each key is a hash of `tokens` + `lastRefill`. Tokens refill continuously at `R` tokens/sec up to capacity `C`; every request spends one token.
- **Pros:** smooths load over time rather than per wall-clock slice, absorbs legitimate bursts up to capacity, and the bucket auto-cleans via `EXPIRE ceil(C / R)`.
- **Cons:** needs refill math and trustworthy time — the current timestamp is passed **in as an argument from Node** (`now = Date.now() / 1000`) rather than read inside Redis, deliberately avoiding clock-skew between app instances and the Redis host.
- **Note:** a bucket that sits idle past its TTL refills in one discontinuous jump at the next request — a known property of the non-smooth token bucket, not a race condition.

### Choosing between them in production

| | Fixed Window | Token Bucket |
|---|---|---|
| Burst behavior | Bursts at window edges (≈2× limit) | Bursts up to capacity, then smooths |
| State per key | 1 string + TTL | 1 hash (tokens, lastRefill) + TTL |
| Cost per request | `INCR` + `EXPIRE` | Refill math + `HMSET` + `EXPIRE` |
| Pick when | Per-window quotas, billing-style ceilings, simplest possible | Public API limits, protecting upstream services, smooth traffic shaping |

---

## API Reference

Interactive API docs: `GET /docs` (Swagger UI, with examples and "Try it out") · Raw spec: `GET /docs.json`.

### `GET /api/data`

Requires the `x-api-key` header. The gateway polices every request on this route.

**Success — 200 OK**
```json
{
  "success": true,
  "message": "Request successfully proxied to backend!",
  "timeStamp": "2026-09-14T20:10:50.123Z"
}
```

**Error — 400 / 401 / 429**
```json
{ "error": "Missing X-API-Key header" }      // 400
{ "error": "Unauthorized API Key" }           // 401
{ "error": "Too Many Request." }              // 429
{ "error": "Internal Gateway Error." }        // 500 (Redis unavailable)
```

### Rate-limit headers

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | Requests allowed per window |
| `X-RateLimit-Remaining` | Count left in the current window |
| `Retry-After` | Seconds to wait before retrying (set on `429`) |

```http
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
Retry-After: 60
Content-Type: application/json
```

Per-key policies (`key-abc`: 100 req/60s, `key-xyz`: 10 req/60s) are declared in `src/config.ts`.

---

## Performance

![Benchmark](assets/img/benchmark.svg)

Measured on a single local Docker `redis:7` container and one gateway instance, using **autocannon** (`10` connections, `10 s`) against the rate-limited route with `key-abc` (limit 100/60s). A no-limiter baseline was measured identically for comparison.

| Scenario | Throughput | Latency p50 | Latency p99 | Total requests |
|---|---|---|---|---|
| Baseline — no rate limiter | ~11,058 req/s | 0.49 ms | 3 ms | 121,610 |
| Fixed-window gateway | ~6,569 req/s | 0.96 ms | 4 ms | 72,256 |

**How to read this honestly:**

- **Latency overhead is ~0.5 ms at p50.** A single-key Lua `eval` is cheap; the gateway is not the bottleneck at these rates.
- **Throughput drops ~40% because of what the test *is*.** With a 100/60s cap, 99.86% of traffic is short-circuited into `429`s — a lighter path than a real mix of proxy-through requests. Treat the drop as "the gateway adds a fast rejection path," not "the gateway is 40% slower."
- **Exactness under load:** of 72,256 requests, the gateway returned **exactly 100 × `200` OK** and the remaining 72,156 as `429` — with **zero `5xx` and zero socket/network errors**. The limit held to the digit at ~6.5k req/s of sustained concurrent traffic.

**Concurrency correctness** (`src/tests/concurrency.test.ts` — 200 parallel requests against a 100-request limit):

```
Results -> Success: 100, Rate Limited: 100   ✓ deterministic, every run
```

Reproduce with `npm run benchmark` and `npm test`.

---

## Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict, ESM) | Type-safe middleware and test contracts |
| Framework | Express 5 | Minimal HTTP surface for a gateway |
| Cache / store | Redis via ioredis | Atomic Lua execution + shared counters + auto-expiring keys |
| Correctness | Lua scripts (`EVAL`) | Atomic check-and-increment without locks or retry loops |
| Tests | Vitest + Supertest | Fast, isolated concurrency/unit tests |
| Load testing | autocannon | Real throughput and latency distributions |

---

## Getting Started

**Prerequisites:** Node.js 18+ and a running Redis (any of: Docker, local install, or a hosted `REDIS_URL`).

```bash
# 1. Start Redis (Docker) — or point at an existing instance
docker run -d -p 6379:6379 --name redis redis:7

# 2. Install dependencies
npm install

# 3. Configure environment (optional — defaults work out of the box)
cp .env.example .env

# 4. Start the gateway on port 3000
npm run dev
```

**Try it:**

```bash
# Authenticated request -> 200 OK
curl -H "x-api-key: key-abc" http://localhost:3000/api/data

# Missing key -> 400
curl http://localhost:3000/api/data

# Unknown key -> 401
curl -H "x-api-key: nope" http://localhost:3000/api/data

# Exhaust the 100/60s window -> 429 with headers
for ($i = 0; $i -lt 110; $i++) { curl.exe -s -o NUL -w "%{http_code}`n" -H "x-api-key: key-abc" http://localhost:3000/api/data }
# ... 100 × 200, then 429, 429, 429 ...
```

**Scripts**

| Command | What it does |
|---|---|
| `npm run dev` | Live-reload dev server (`tsx watch`) |
| `npm run build` | Type-check + compile to `dist/` and copy `.lua` scripts alongside it |
| `npm start` | Build then run from `dist/server.js` (production path) |
| `npm test` | Vitest suite — unit + concurrency (needs Redis) |
| `npm run benchmark` | Autocannon load test against the gateway |

> The `.lua` files must sit next to the compiled JS. `scripts/copy-assets.cjs` handles this during build, so `npm start` (not just `tsx`) works from `dist/`.

---

## Configuration

### Environment (`src/redis/client.ts`, `src/server.ts`)

| Variable | Purpose | Default |
|---|---|---|
| `REDIS_URL` | Full Redis connection string (preferred; Railway injects this) | �?" |
| `REDIS_HOST` / `REDIS_PORT` | Fallback connection | `localhost` / `6379` |
| `PORT` | Gateway listen port | `3000` |
| `ADMIN_SECRET` | Secret required by protected `/admin/*` endpoints via `X-Admin-Key` | �?" |

### Per-key limits (`src/config.ts`)

```ts
"key-abc": { limit: 100, windowSec: 60 },  // standard consumer
"key-xyz": { limit: 10,  windowSec: 60 },  // stricter tier for testing
```

Limits are hardcoded by design in this project to keep the demo self-contained; the [At Larger Scale](#at-larger-scale) section covers moving them to a config service.

---

## Testing

```bash
npm test
```

All tests run against a **real Redis** (no mocks) and flush state between runs. Vitest is configured with `fileParallelism: false` so test files never clobber each other's keys.

| Test | What it proves |
|---|---|
| `src/tests/concurrency.test.ts` | 200 parallel requests vs a 100 limit → **exactly** 100 × `200`, 100 × `429`. The regression test for the original race condition. |
| `src/tests/unit/tokenBucket.test.ts` | Bucket initializes full, refills over time, and correctly rejects an exhausted bucket (script evaluated directly). |
| `src/tests/unit/fixedWindow.test.ts` | Counts increment within a window and keys expire with the correct TTL. |

```
 Test Files  3 passed (3)
      Tests  5 passed (5)
```

---

## Project Structure

```
rate-limiter-gateway/
├── assets/img/                 # README diagrams (architecture, benchmark chart)
├── scripts/
│   ├── clean.cjs               # wipes dist/
│   └── copy-assets.cjs         # copies .lua scripts into dist/redis/scripts/
├── src/
│   ├── server.ts               # Express app: Swagger (/docs), /api (rate-limited), /admin
?   ??? docs/
?   ?   ??? openapi.ts          # OpenAPI spec served by Swagger UI
│   ├── config.ts               # per-API-key limits (limit, windowSec)
│   ├── middleware/
│   │   ├── rateLimiter.ts      # fixed-window atomic middleware (active)
│   │   └── strategies/
│   │       └── tokenBucket.ts  # token-bucket atomic middleware (ready to mount)
│   ├── redis/
│   │   ├── client.ts           # shared ioredis client (REDIS_URL || host/port)
│   │   └── scripts/
│   │       ├── fixedWindow.lua # atomic check → INCR → EXPIRE
│   │       └── tokenBucket.lua # atomic HMGET → refill → HMSET → EXPIRE
│   ├── routes/
│   │   └── dummyApi.ts         # fake backend: GET /api/data
│   └── tests/
│       ├── unit/               # fixedWindow, tokenBucket script behavior
│       ├── concurrency.test.ts # the 200-vs-100 race regression test
│       └── benchmark.ts        # autocannon harness (npm run benchmark)
└── .env.example                # documented env vars
```

---

## Design Decisions

- **Atomicity in Redis, not in code.** The gateway never trusts an in-process counter. All state mutations are single-key Lua scripts, which is exactly what makes the system safe across multiple instances by construction.
- **Single-key scripts only.** Every script touches exactly one Redis key, keeping the implementation compatible with Redis Cluster sharding (no cross-slot operations).
- **Time from the caller, not the server.** The token bucket passes `Date.now()` from Node as an argument instead of calling `TIME` inside Redis, avoiding clock-skew bugs when app hosts and Redis hosts disagree.
- **State that cleans itself up.** Fixed-window keys expire at window end; token-bucket keys get `EXPIRE ceil(C / R)` so idle clients don't accumulate orphaned state.
- **Standard signals on rejection.** `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `Retry-After` give clients a deterministic retry story without needing to reverse-engineer the policy.
- **Real Redis in tests, zero mocks.** The concurrency test proves the property that matters (exact limit under parallel load) on the same store used in production.

---

## Deployment

The gateway is deploy-ready for platforms like **Railway**, which inject `REDIS_URL` automatically:

1. Provision a Redis resource and connect it to the service (or set `REDIS_URL` manually).
2. `npm run build` then `npm start` (the build step copies the `.lua` scripts into `dist/`).
3. Scale horizontally — every instance points at the same Redis and enforces the same limits.

**Live demo:** https://ratelimiter.anishpoudel635.com.np

---

## At Larger Scale

This solution is deliberately small, and I know precisely where its edges are. First, Redis is a single point of failure — in production I'd stand it up on **Redis Cluster** (or at least Sentinel for failover) so a Redis outage can't take the gateway down; the single-key Lua scripts are already cluster-safe with zero rework. Second, fixed windows permit a **boundary burst** of up to ~2× the limit; for stricter guarantees I'd swap in a **sliding-window log** — a sorted set of request timestamps trimmed with `ZREMRANGEBYSCORE` and counted with `ZCARD` inside one Lua script — at the cost of more memory per key. Third, a real deployment would add a **circuit breaker** so the gateway fails fast with `503`/`429` instead of queueing when the upstream is unhealthy, plus **observability** (rate-limit hit ratios, Redis latency percentiles, idle-key eviction) and **policies served from a config service or database** so tenant tiers change without a redeploy. Finally, I'd emit the **IETF-standard `RateLimit-*` headers** as clients migrate toward them, and would lift the already-implemented token-bucket strategy into the hot path whenever traffic needs smooth throttling rather than hard windows.

---

## License

ISC