import "dotenv/config";
import express, { Application } from "express";
import router from "./routes/dummyApi";
import { atomicRateLimiter } from "./middleware/rateLimiter";

const app: Application = express();
const PORT = process.env.PORT || 3000;

// Trust the first proxy hop (Railway, Render, Nginx, etc.)
app.set('trust proxy', 1);

app.use(express.json());

app.use("/api", atomicRateLimiter, router);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Gateway running on port ${PORT}`);
  });
}

export default app;