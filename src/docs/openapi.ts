const errorExample = (message: string) => ({
  type: "object" as const,
  properties: { error: { type: "string" as const, example: message } },
  required: ["error"],
});

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Rate Limiter Gateway API",
    version: "1.0.0",
    description: [
      "Production-style Redis-backed API gateway that enforces per-key and per-IP rate limits using atomic Lua scripts.",
      "",
      "## Authentication",
      "- **Gateway routes (`/api/*`)**: pass your API key in the `x-api-key` header.",
      "- **Admin routes (`/admin/*`)**: pass the admin secret in the `x-admin-key` header (must match `ADMIN_SECRET`).",
      "- **Public**: `GET /admin/health`, `GET /docs`, `GET /docs.json`.",
      "",
      "## Rate-Limit Behavior",
      "Each API key has a configured request `limit` per `windowSec` (fixed window). The gateway also enforces a per-IP limit in the same window.",
      "",
      "### Response Headers (successful / rate-limited requests)",
      "| Header | Meaning |",
      "| --- | --- |",
      "| `X-RateLimit-Limit` | Max requests allowed for the API key in the current window |",
      "| `X-RateLimit-Remaining` | Remaining API-key requests in the current window |",
      "| `X-RateLimit-Limit-IP` | Max requests allowed per IP in the current window |",
      "| `X-RateLimit-Remaining-IP` | Remaining IP requests in the current window |",
      "| `Retry-After` | Seconds until the window resets (returned on `429`) |",
      "",
      "## Quick Start",
      "1. Click **Authorize** and set `ApiKeyAuth` (for `/api/data`) and/or `AdminKeyAuth` (for `/admin/*`).",
      "2. Call `GET /api/data` to see rate-limit headers.",
      "3. Use admin endpoints to inspect traffic and manage keys.",
    ].join("\n"),
    contact: { name: "Rate Limiter Gateway" },
    license: { name: "ISC" },
  },
  servers: [
    { url: "https://ratelimiter.anishpoudel635.com.np", description: "Production" },
    { url: "/", description: "Current host (local / same-origin)" },
  ],
  tags: [
    { name: "Gateway", description: "Rate-limited proxied API endpoints." },
    { name: "Admin", description: "Operational health, traffic metrics, and API key management." },
  ],
  components: {
    securitySchemes: {
      ApiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "x-api-key",
        description: "API key used by the rate limiter (example: `key-abc`).",
      },
      AdminKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "x-admin-key",
        description: "Admin secret. Must match the server `ADMIN_SECRET` environment variable.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: { error: { type: "string", description: "Human-readable error message." } },
        required: ["error"],
      },
      DataResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: true },
          message: { type: "string", example: "Request successfully proxied to backend!" },
          timeStamp: { type: "string", format: "date-time", example: "2026-09-14T20:10:50.123Z" },
        },
        required: ["success", "message", "timeStamp"],
      },
      HealthResponse: {
        type: "object",
        properties: {
          status: { type: "string", example: "ok" },
          uptime: { type: "number", example: 123.45, description: "Process uptime in seconds." },
          timestamp: { type: "string", format: "date-time" },
          redis: { type: "string", enum: ["connected", "error"], example: "connected" },
        },
        required: ["status", "uptime", "timestamp", "redis"],
      },
      KeyConfig: {
        type: "object",
        properties: {
          key: { type: "string", example: "key-abc" },
          limit: { type: "integer", minimum: 1, example: 100, description: "Max requests allowed per window." },
          windowSec: { type: "integer", minimum: 1, example: 60, description: "Fixed window size in seconds." },
        },
        required: ["key", "limit", "windowSec"],
      },
      KeyStats: {
        type: "object",
        properties: {
          apiKey: { type: "string", example: "key-abc" },
          limit: { type: "integer", example: 100 },
          currentCount: { type: "integer", example: 12, description: "Requests consumed in the current window." },
          remaining: { type: "integer", example: 88 },
          windowSec: { type: "integer", example: 60 },
        },
        required: ["apiKey", "limit", "currentCount", "remaining", "windowSec"],
      },
      IpStat: {
        type: "object",
        properties: {
          ip: { type: "string", example: "127.0.0.1" },
          count: { type: "integer", example: 5, description: "Requests seen from this IP in the current window." },
        },
        required: ["ip", "count"],
      },
      StatsResponse: {
        type: "object",
        properties: {
          keyStats: { type: "array", items: { $ref: "#/components/schemas/KeyStats" } },
          ipStats: { type: "array", items: { $ref: "#/components/schemas/IpStat" } },
          ipLimit: { type: "integer", example: 20, description: "Global per-IP limit applied per window." },
        },
        required: ["keyStats", "ipStats", "ipLimit"],
      },
      TrafficPoint: {
        type: "object",
        properties: {
          windowStart: { type: "integer", example: 1710000000, description: "Window start (unix seconds, sample window)." },
          startIso: { type: "string", format: "date-time" },
          requests: { type: "integer", example: 120 },
          blocked: { type: "integer", example: 8 },
        },
        required: ["windowStart", "startIso", "requests", "blocked"],
      },
      TrafficResponse: {
        type: "object",
        properties: {
          windowSec: { type: "integer", example: 60, description: "Sample window size in seconds." },
          points: { type: "array", items: { $ref: "#/components/schemas/TrafficPoint" } },
        },
        required: ["windowSec", "points"],
      },
      SummaryResponse: {
        type: "object",
        properties: {
          keys: { type: "integer", example: 2 },
          requestsThisWindow: { type: "integer", example: 42 },
          blockedThisWindow: { type: "integer", example: 3 },
          blockedTotal: { type: "integer", example: 120 },
          activeIps: { type: "integer", example: 5 },
          ipLimit: { type: "integer", example: 20 },
          uptime: { type: "number", example: 3600.5 },
          now: { type: "integer", example: 1710000123456 },
          keyStats: { type: "array", items: { $ref: "#/components/schemas/KeyStats" } },
        },
        required: ["keys", "requestsThisWindow", "blockedThisWindow", "blockedTotal", "activeIps", "ipLimit", "uptime", "now", "keyStats"],
      },
      KeyCreateRequest: {
        type: "object",
        properties: {
          key: { type: "string", example: "partner-key-1", description: "Unique API key identifier." },
          limit: { type: "integer", minimum: 1, example: 100 },
          windowSec: { type: "integer", minimum: 1, example: 60 },
        },
        required: ["key", "limit", "windowSec"],
      },
      KeyPatchRequest: {
        type: "object",
        description: "Provide at least one field to update.",
        properties: {
          limit: { type: "integer", minimum: 1, example: 200 },
          windowSec: { type: "integer", minimum: 1, example: 120 },
        },
      },
      DeleteKeyResponse: {
        type: "object",
        properties: {
          deleted: { type: "boolean", example: true },
          key: { type: "string", example: "partner-key-1" },
        },
        required: ["deleted", "key"],
      },
      KeysListResponse: {
        type: "object",
        properties: { keys: { type: "array", items: { $ref: "#/components/schemas/KeyConfig" } } },
        required: ["keys"],
      },
      IpStatsResponse: {
        type: "object",
        properties: {
          windowSec: { type: "integer", example: 60 },
          ipLimit: { type: "integer", example: 20 },
          ips: { type: "array", items: { $ref: "#/components/schemas/IpStat" } },
        },
        required: ["windowSec", "ipLimit", "ips"],
      },
    },
  },
  paths: {
    "/api/data": {
      get: {
        tags: ["Gateway"],
        operationId: "getProxiedData",
        summary: "Fetch proxied data",
        description: "Rate-limited gateway endpoint. Requires a valid `x-api-key`. Returns standard rate-limit headers on success and on key-based rejection.",
        security: [{ ApiKeyAuth: [] }],
        responses: {
          "200": {
            description: "Request allowed and proxied",
            headers: {
              "X-RateLimit-Limit": { schema: { type: "integer", example: 100 }, description: "Requests allowed per window" },
              "X-RateLimit-Remaining": { schema: { type: "integer", example: 99 }, description: "Requests remaining in current window" },
              "X-RateLimit-Limit-IP": { schema: { type: "integer", example: 20 }, description: "Per-IP limit for the window" },
              "X-RateLimit-Remaining-IP": { schema: { type: "integer", example: 19 }, description: "Per-IP remaining count" },
            },
            content: { "application/json": { schema: { $ref: "#/components/schemas/DataResponse" } } },
          },
          "400": { description: "Missing X-API-Key header", content: { "application/json": { schema: errorExample("Missing X-API-Key header") } } },
          "401": { description: "Unknown API key", content: { "application/json": { schema: errorExample("Unauthorized API Key") } } },
          "429": {
            description: "Rate limit exceeded (key or IP)",
            headers: {
              "Retry-After": { schema: { type: "integer", example: 60 }, description: "Seconds until window reset" },
              "X-RateLimit-Limit": { schema: { type: "integer", example: 100 } },
              "X-RateLimit-Remaining": { schema: { type: "integer", example: 0 } },
              "X-RateLimit-Limit-IP": { schema: { type: "integer", example: 20 } },
              "X-RateLimit-Remaining-IP": { schema: { type: "integer", example: 0 } },
            },
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
                examples: {
                  keyLimit: { summary: "API key limit exceeded", value: { error: "Too Many Request." } },
                  ipLimit: { summary: "IP limit exceeded", value: { error: "Too Many Requests (IP Limit Exceeded)" } },
                },
              },
            },
          },
          "500": { description: "Internal gateway error", content: { "application/json": { schema: errorExample("Internal Gateway Error.") } } },
        },
      },
    },
    "/admin/health": {
      get: {
        tags: ["Admin"],
        operationId: "getHealth",
        summary: "Health check",
        description: "Public health endpoint. Reports process uptime and Redis connectivity.",
        responses: {
          "200": { description: "Service health", content: { "application/json": { schema: { $ref: "#/components/schemas/HealthResponse" } } } },
        },
      },
    },
    "/admin/summary": {
      get: {
        tags: ["Admin"],
        operationId: "getSummary",
        summary: "Overview summary",
        description: "Returns high-level counters for the current window plus per-key stats.",
        security: [{ AdminKeyAuth: [] }],
        responses: {
          "200": { description: "Summary", content: { "application/json": { schema: { $ref: "#/components/schemas/SummaryResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "500": { description: "Server error", content: { "application/json": { schema: errorExample("Failed to fetch summary") } } },
        },
      },
    },
    "/admin/stats": {
      get: {
        tags: ["Admin"],
        operationId: "getStats",
        summary: "Current window stats",
        description: "Returns per-key usage for the current window and active IP counters.",
        security: [{ AdminKeyAuth: [] }],
        responses: {
          "200": { description: "Stats", content: { "application/json": { schema: { $ref: "#/components/schemas/StatsResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "500": { description: "Server error", content: { "application/json": { schema: errorExample("Failed to fetch stats") } } },
        },
      },
    },
    "/admin/traffic": {
      get: {
        tags: ["Admin"],
        operationId: "getTraffic",
        summary: "Traffic time series",
        description: "Returns request/blocked counts per sample window for the requested time range.",
        security: [{ AdminKeyAuth: [] }],
        parameters: [
          {
            name: "minutes",
            in: "query",
            required: false,
            schema: { type: "integer", minimum: 1, default: 10, example: 10 },
            description: "How many minutes of history to return (defaults to 10).",
          },
        ],
        responses: {
          "200": { description: "Traffic points", content: { "application/json": { schema: { $ref: "#/components/schemas/TrafficResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "500": { description: "Server error", content: { "application/json": { schema: errorExample("Failed to fetch traffic") } } },
        },
      },
    },
    "/admin/keys": {
      get: {
        tags: ["Admin"],
        operationId: "listKeys",
        summary: "List API keys",
        description: "Lists all configured API keys and their rate-limit policies.",
        security: [{ AdminKeyAuth: [] }],
        responses: {
          "200": { description: "Key list", content: { "application/json": { schema: { $ref: "#/components/schemas/KeysListResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
        },
      },
      post: {
        tags: ["Admin"],
        operationId: "createKey",
        summary: "Create API key",
        description: "Creates a new API key with a fixed-window limit policy.",
        security: [{ AdminKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/KeyCreateRequest" },
              example: { key: "partner-key-1", limit: 100, windowSec: 60 },
            },
          },
        },
        responses: {
          "201": { description: "Created", content: { "application/json": { schema: { $ref: "#/components/schemas/KeyConfig" } } } },
          "400": { description: "Invalid payload", content: { "application/json": { schema: errorExample("'limit' must be a positive integer") } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "409": { description: "Key already exists", content: { "application/json": { schema: errorExample("API key 'partner-key-1' already exists") } } },
          "500": { description: "Server error", content: { "application/json": { schema: errorExample("Failed to create key") } } },
        },
      },
    },
    "/admin/keys/{key}": {
      patch: {
        tags: ["Admin"],
        operationId: "updateKey",
        summary: "Update API key",
        description: "Updates `limit` and/or `windowSec` for an existing API key.",
        security: [{ AdminKeyAuth: [] }],
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" }, description: "API key identifier.", example: "partner-key-1" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/KeyPatchRequest" },
              examples: {
                updateLimit: { summary: "Update limit", value: { limit: 200 } },
                updateWindow: { summary: "Update window", value: { windowSec: 120 } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Updated", content: { "application/json": { schema: { $ref: "#/components/schemas/KeyConfig" } } } },
          "400": { description: "Invalid payload", content: { "application/json": { schema: errorExample("No valid fields to update") } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "404": { description: "Key not found", content: { "application/json": { schema: errorExample("API key 'partner-key-1' not found") } } },
        },
      },
      delete: {
        tags: ["Admin"],
        operationId: "deleteKey",
        summary: "Delete API key",
        description: "Deletes an existing API key.",
        security: [{ AdminKeyAuth: [] }],
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" }, description: "API key identifier.", example: "partner-key-1" }],
        responses: {
          "200": { description: "Deleted", content: { "application/json": { schema: { $ref: "#/components/schemas/DeleteKeyResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "404": { description: "Key not found", content: { "application/json": { schema: errorExample("API key 'partner-key-1' not found") } } },
        },
      },
    },
    "/admin/ips": {
      get: {
        tags: ["Admin"],
        operationId: "getIpStats",
        summary: "IP usage stats",
        description: "Returns per-IP request counts for the active window.",
        security: [{ AdminKeyAuth: [] }],
        parameters: [
          { name: "window", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 60, example: 60 }, description: "Window size in seconds (defaults to 60)." },
        ],
        responses: {
          "200": { description: "IP stats", content: { "application/json": { schema: { $ref: "#/components/schemas/IpStatsResponse" } } } },
          "401": { description: "Missing admin key", content: { "application/json": { schema: errorExample("Missing X-Admin-Key header") } } },
          "403": { description: "Invalid admin key", content: { "application/json": { schema: errorExample("Forbidden") } } },
          "500": { description: "Server error", content: { "application/json": { schema: errorExample("Failed to fetch IP stats") } } },
        },
      },
    },
  },
} as const;
