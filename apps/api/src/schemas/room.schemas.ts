import { z } from "zod";

export const createRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Room name must be at least 2 characters")
    .max(100, "Room name cannot exceed 100 characters"),
  description: z
    .string()
    .trim()
    .max(500, "Description cannot exceed 500 characters")
    .optional(),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).default("PRIVATE"),
  defaultLanguage: z.string().trim().min(1).default("typescript"),
  maxParticipants: z.coerce.number().int().min(2).max(50).default(10)
});

export const updateRoomSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Room name must be at least 2 characters")
    .max(100, "Room name cannot exceed 100 characters")
    .optional(),
  description: z
    .string()
    .trim()
    .max(500, "Description cannot exceed 500 characters")
    .optional(),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).optional(),
  defaultLanguage: z.string().trim().min(1).optional(),
  maxParticipants: z.coerce.number().int().min(2).max(50).optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional()
});

export const createInvitationSchema = z.object({
  role: z.enum(["ADMIN", "EDITOR", "VIEWER"]).default("EDITOR"),
  intendedEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Invalid email format")
    .optional()
    .or(z.literal("")),
  expiresInHours: z.coerce.number().min(1).max(168).default(48) // 1h to 7d
});

export const updateMemberRoleSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "EDITOR", "VIEWER"])
});

export const joinRoomSchema = z.object({
  invitationToken: z.string().trim().optional(),
  roomCode: z.string().trim().optional()
});
