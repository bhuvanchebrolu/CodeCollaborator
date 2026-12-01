import { z } from "zod";

export const SUPPORTED_LANGUAGES = [
  "javascript",
  "typescript",
  "python",
  "html",
  "css",
  "json"
] as const;

export const supportedLanguageSchema = z.enum(SUPPORTED_LANGUAGES);

const SAFE_FLAT_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

export const safeFlatFileNameSchema = z
  .string()
  .trim()
  .min(1, "File name is required.")
  .max(100, "File name cannot exceed 100 characters.")
  .refine(
    (val) =>
      !val.includes("/") &&
      !val.includes("\\") &&
      !val.includes("..") &&
      !val.includes("\0") &&
      SAFE_FLAT_FILENAME_REGEX.test(val),
    {
      message:
        "File name must be a valid flat filename (letters, numbers, '.', '-', '_'; no path separators or '..')."
    }
  );

export const createCollabTicketSchema = z
  .object({
    purpose: z.enum(["yjs", "socket"]),
    fileId: z.string().trim().min(1).optional()
  })
  .refine((data) => data.purpose !== "yjs" || Boolean(data.fileId), {
    message: "fileId is required when requesting a Yjs document ticket.",
    path: ["fileId"]
  });

export const createFileSchema = z.object({
  path: safeFlatFileNameSchema,
  language: supportedLanguageSchema.optional(),
  content: z.string().max(500_000, "Initial file content exceeds maximum size.").optional()
});

export const updateFileSchema = z
  .object({
    path: safeFlatFileNameSchema.optional(),
    language: supportedLanguageSchema.optional()
  })
  .refine((data) => data.path !== undefined || data.language !== undefined, {
    message: "At least one of 'path' or 'language' must be provided."
  });

export function inferLanguageFromFilename(filename: string, fallback: string = "typescript"): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return "javascript";
  }
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".json")) return "json";
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(fallback) ? fallback : "typescript";
}

export function getDefaultFileForLanguage(language: string, roomName: string): {
  path: string;
  language: string;
  content: string;
} {
  switch (language) {
    case "javascript":
      return {
        path: "index.js",
        language: "javascript",
        content: `// ${roomName} — Collaborative JavaScript Workspace\n\nfunction greet(name) {\n  return \`Hello, \${name}! Welcome to Code Collaborator X.\`;\n}\n\nconsole.log(greet("Developer"));\n`
      };
    case "python":
      return {
        path: "main.py",
        language: "python",
        content: `# ${roomName} — Collaborative Python Workspace\n\ndef greet(name: str) -> str:\n    return f"Hello, {name}! Welcome to Code Collaborator X."\n\nif __name__ == "__main__":\n    print(greet("Developer"))\n`
      };
    case "html":
      return {
        path: "index.html",
        language: "html",
        content: `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>${roomName}</title>\n</head>\n<body>\n  <h1>Welcome to ${roomName}</h1>\n</body>\n</html>\n`
      };
    case "css":
      return {
        path: "styles.css",
        language: "css",
        content: `/* ${roomName} — Collaborative Stylesheet */\n\n:root {\n  --surface: #0b0e14;\n  --accent: #7c5cff;\n}\n\nbody {\n  background: var(--surface);\n  color: #f4f6fb;\n}\n`
      };
    case "json":
      return {
        path: "config.json",
        language: "json",
        content: `{\n  "workspace": ${JSON.stringify(roomName)},\n  "collaborative": true,\n  "engine": "yjs"\n}\n`
      };
    case "typescript":
    default:
      return {
        path: "main.ts",
        language: "typescript",
        content: `// ${roomName} — Collaborative TypeScript Workspace\n\nexport function greet(name: string): string {\n  return \`Hello, \${name}! Welcome to Code Collaborator X.\`;\n}\n\nconsole.log(greet("Developer"));\n`
      };
  }
}
