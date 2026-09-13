import express, { Application } from "express";
import router from "./routes/dummyApi";
import { naiveFixedWindowLimiter } from "./middleware/rateLimiter";

const app: Application = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.use("/api", naiveFixedWindowLimiter, router);

app.listen(PORT, () => {
  console.log(`Gateway running on http://localhost:${PORT}`);
});
