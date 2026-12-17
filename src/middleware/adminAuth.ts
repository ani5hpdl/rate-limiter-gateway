import crypto from "crypto";
import { Request, Response, NextFunction } from "express";

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const adminKey = req.headers["x-admin-key"];

    if (typeof adminKey !== "string" || adminKey.length === 0) {
        res.status(401).json({ error: "Missing X-Admin-Key header" });
        return;
    }

    const expected = process.env.ADMIN_SECRET;

    if (!expected) {
        console.error("FATAL: ADMIN_SECRET environment variable is not set");
        res.status(500).json({ error: "Admin authentication is not configured" });
        return;
    }

    const provided = Buffer.from(adminKey, "utf8");
    const secret = Buffer.from(expected, "utf8");

    if (provided.length !== secret.length || !crypto.timingSafeEqual(provided, secret)) {
        res.status(403).json({ error: "Forbidden" });
        return;
    }

    next();
}
