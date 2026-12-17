import "dotenv/config";
import express, { Application } from "express";
import swaggerUi from "swagger-ui-express";
import router from "./routes/dummyApi";
import { atomicRateLimiter } from "./middleware/rateLimiter";
import adminRouter from "./routes/admin";
import { loadKeysFromRedis } from "./services/keyStore";
import { openApiSpec } from "./docs/openapi";

const app: Application = express();
const PORT = process.env.PORT || 3000;

// Trust the first proxy hop (Railway, Render, Nginx, etc.)
app.set('trust proxy', 1);

app.use(express.json());

const swaggerUiOptions: swaggerUi.SwaggerUiOptions = {
  customSiteTitle: "Rate Limiter Gateway | API Docs",
  customCss: `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
    :root { --brand: #0ea5e9; --brand-2: #6366f1; --ink: #0f172a; --muted: #64748b; --surface: #ffffff; --bg: #f8fafc; --line: #e2e8f0; --ok: #10b981; --warn: #f59e0b; --err: #ef4444; }
    body { margin: 0; background: var(--bg); }
    .swagger-ui { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--ink); }
    .swagger-ui .topbar { display: none; }
    .swagger-ui .info { margin: 32px 0 24px; }
    .swagger-ui .info .title { font-size: 32px; font-weight: 700; color: var(--ink); letter-spacing: -0.02em; }
    .swagger-ui .info .title small.version-stamp { background: linear-gradient(135deg, var(--brand), var(--brand-2)); border-radius: 999px; padding: 6px 10px; }
    .swagger-ui .info .title small pre { color: #fff; font-weight: 600; font-family: Inter, sans-serif; }
    .swagger-ui .info .description p, .swagger-ui .info .description li { color: #334155; font-size: 14px; line-height: 1.75; }
    .swagger-ui .info .description h3 { color: var(--ink); margin-top: 20px; font-weight: 600; }
    .swagger-ui .info .description code { background: #eef2ff; color: #4338ca; padding: 2px 6px; border-radius: 5px; font-size: 12px; }
    .swagger-ui .scheme-container { background: var(--surface); box-shadow: none; border: 1px solid var(--line); border-radius: 12px; padding: 16px 20px; margin: 0 0 20px; }
    .swagger-ui .opblock-tag { font-size: 18px; font-weight: 600; color: var(--ink); border-bottom: 1px solid var(--line); }
    .swagger-ui .opblock { border-radius: 10px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); border: 1px solid var(--line); margin: 0 0 12px; overflow: hidden; }
    .swagger-ui .opblock .opblock-summary { padding: 10px 16px; }
    .swagger-ui .opblock .opblock-summary-method { border-radius: 6px; font-size: 12px; font-weight: 700; min-width: 72px; font-family: Inter, sans-serif; }
    .swagger-ui .opblock.opblock-get { background: #f0f9ff; border-color: #bae6fd; }
    .swagger-ui .opblock.opblock-get .opblock-summary-method { background: #0284c7; }
    .swagger-ui .opblock.opblock-post { background: #ecfdf5; border-color: #a7f3d0; }
    .swagger-ui .opblock.opblock-post .opblock-summary-method { background: #059669; }
    .swagger-ui .opblock.opblock-patch { background: #fffbeb; border-color: #fde68a; }
    .swagger-ui .opblock.opblock-patch .opblock-summary-method { background: #d97706; }
    .swagger-ui .opblock.opblock-delete { background: #fef2f2; border-color: #fecaca; }
    .swagger-ui .opblock.opblock-delete .opblock-summary-method { background: #dc2626; }
    .swagger-ui .opblock .opblock-summary-path { font-weight: 600; font-size: 14px; color: var(--ink); }
    .swagger-ui .opblock .opblock-summary-description { color: var(--muted); font-size: 13px; }
    .swagger-ui .btn { border-radius: 8px; font-weight: 600; font-family: Inter, sans-serif; box-shadow: none; }
    .swagger-ui .btn.authorize { border-color: var(--brand); color: var(--brand); }
    .swagger-ui .btn.authorize svg { fill: var(--brand); }
    .swagger-ui .btn.authorize:hover { background: #f0f9ff; }
    .swagger-ui .btn.execute { background: linear-gradient(135deg, var(--brand), #0284c7); border-color: #0284c7; }
    .swagger-ui .model-box { background: #f8fafc; border-radius: 8px; }
    .swagger-ui section.models { border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
    .swagger-ui section.models h4 { color: var(--ink); font-weight: 600; }
    .swagger-ui table thead tr th { color: var(--muted); font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    .swagger-ui .parameter__name.required span { color: var(--err); }
    .swagger-ui .response-col_status { font-weight: 600; }
    .swagger-ui .responses-inner h4, .swagger-ui .responses-inner h5 { color: var(--ink); font-weight: 600; }
    .swagger-ui .markdown code, .swagger-ui .renderedMarkdown code { background: #eef2ff; color: #4338ca; padding: 2px 6px; border-radius: 5px; }
    .swagger-ui .wrapper { max-width: 1200px; padding: 0 24px; }
    .swagger-ui .info .description { max-width: 860px; }
    .swagger-ui .filter .operation-filter-input { border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; font-family: Inter, sans-serif; }
    .swagger-ui .copy-to-clipboard { border-radius: 6px; }
    .swagger-ui textarea { border-radius: 8px; border-color: var(--line); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  `,
  swaggerOptions: {
    docExpansion: "list",
    defaultModelsExpandDepth: 1,
    defaultModelExpandDepth: 2,
    displayRequestDuration: true,
    filter: true,
    persistAuthorization: true,
    tryItOutEnabled: true,
    syntaxHighlight: { activate: true, theme: "agate" },
    operationsSorter: "alpha",
    tagsSorter: "alpha",
  },
};

app.get("/docs.json", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(openApiSpec);
});
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec, swaggerUiOptions));

app.get("/", (_req, res) => {
  res.redirect("/docs");
});

app.use("/api", atomicRateLimiter, router);
app.use("/admin", adminRouter);

if (require.main === module) {
  loadKeysFromRedis()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Gateway running on port ${PORT}`);
      });
    })
    .catch((err) => {
      console.error("Failed to bootstrap keys from Redis — starting with defaults", err);
      app.listen(PORT, () => {
        console.log(`Gateway running on port ${PORT} (default keys)`);
      });
    });
}

export default app;