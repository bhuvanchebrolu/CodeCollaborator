import { Router } from "express";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "code-collaborator-api",
    timestamp: new Date().toISOString()
  });
});
