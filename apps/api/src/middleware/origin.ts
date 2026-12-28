import type { NextFunction, Request, Response } from "express";
import { isAllowedWebOrigin } from "../lib/origins";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export function originGuard(req: Request, res: Response, next: NextFunction) {
  if (SAFE.has(req.method)) {
    next();
    return;
  }
  if (req.originalUrl.startsWith("/api/v1/webhooks/")) {
    next();
    return;
  }
  const origin = req.get("origin");
  if (!isAllowedWebOrigin(origin)) {
    res.status(403).json({ error: "Origin not allowed" });
    return;
  }
  next();
}
