import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AuthError } from "../services/auth.service.js";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    const issues = (error as any).issues || (error as any).errors || [];
    const formattedErrors = issues.map((e: any) => ({
      field: Array.isArray(e.path) ? e.path.join(".") : String(e.path ?? ""),
      message: e.message
    }));

    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: formattedErrors[0]?.message || "Validation failed.",
        details: formattedErrors
      }
    });
    return;
  }

  if (error instanceof AuthError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message
      }
    });
    return;
  }

  console.error("Unhandled API error:", error);
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected server error occurred."
    }
  });
};
