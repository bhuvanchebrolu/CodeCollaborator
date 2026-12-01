import { prisma } from "../config/prisma.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  getRefreshTokenExpiry,
  getGuestExpiry
} from "../utils/tokens.js";
import type { RegisterInput, LoginInput, GuestInput } from "../schemas/auth.schemas.js";
import type { AuthUser, SessionInfo } from "@ccx/shared";

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = "AuthError";
  }
}

function toAuthUser(user: {
  id: string;
  email: string | null;
  username: string | null;
  fullName: string | null;
  displayName: string;
  avatarUrl: string | null;
  kind: "REGISTERED" | "GUEST";
  guestExpiresAt: Date | null;
  createdAt: Date;
}): AuthUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    fullName: user.fullName,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    kind: user.kind === "REGISTERED" ? "registered" : "guest",
    guestExpiresAt: user.guestExpiresAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString()
  };
}

export class AuthService {
  static async register(
    input: RegisterInput,
    metadata: { userAgent?: string; ipAddress?: string }
  ) {
    const existingEmail = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() }
    });
    if (existingEmail) {
      throw new AuthError("EMAIL_IN_USE", "An account with this email already exists.", 409);
    }

    const existingUsername = await prisma.user.findUnique({
      where: { username: input.username }
    });
    if (existingUsername) {
      throw new AuthError("USERNAME_IN_USE", "This username is already taken.", 409);
    }

    const passwordHash = await hashPassword(input.password);

    const user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        username: input.username,
        fullName: input.fullName,
        displayName: input.fullName || input.username,
        passwordHash,
        kind: "REGISTERED"
      }
    });

    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
        expiresAt: getRefreshTokenExpiry()
      }
    });

    const accessToken = generateAccessToken({
      userId: user.id,
      kind: "REGISTERED",
      email: user.email,
      username: user.username
    });

    return {
      user: toAuthUser(user),
      accessToken,
      refreshToken,
      sessionId: session.id
    };
  }

  static async login(
    input: LoginInput,
    metadata: { userAgent?: string; ipAddress?: string }
  ) {
    const identifier = input.identifier.trim();
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier.toLowerCase() },
          { username: identifier }
        ]
      }
    });

    if (!user || !user.passwordHash || user.kind !== "REGISTERED") {
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email/username or password.", 401);
    }

    const isMatch = await verifyPassword(user.passwordHash, input.password);
    if (!isMatch) {
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email/username or password.", 401);
    }

    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
        expiresAt: getRefreshTokenExpiry()
      }
    });

    const accessToken = generateAccessToken({
      userId: user.id,
      kind: "REGISTERED",
      email: user.email,
      username: user.username
    });

    return {
      user: toAuthUser(user),
      accessToken,
      refreshToken,
      sessionId: session.id
    };
  }

  static async createGuest(
    input: GuestInput,
    metadata: { userAgent?: string; ipAddress?: string }
  ) {
    const guestExpiry = getGuestExpiry();
    const displayName = input.displayName.trim();

    const user = await prisma.user.create({
      data: {
        displayName,
        kind: "GUEST",
        guestExpiresAt: guestExpiry
      }
    });

    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress,
        expiresAt: guestExpiry
      }
    });

    const accessToken = generateAccessToken({
      userId: user.id,
      kind: "GUEST"
    });

    return {
      user: toAuthUser(user),
      accessToken,
      refreshToken,
      sessionId: session.id
    };
  }

  static async refresh(
    rawRefreshToken: string,
    metadata: { userAgent?: string; ipAddress?: string }
  ) {
    if (!rawRefreshToken) {
      throw new AuthError("NO_TOKEN", "Refresh token required.", 401);
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const session = await prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true }
    });

    if (!session) {
      throw new AuthError("INVALID_TOKEN", "Invalid refresh token.", 401);
    }

    // Refresh token reuse detection:
    // If the token has already been revoked, it may have been stolen and reused.
    if (session.revokedAt) {
      // Invalidate ALL sessions for this user as a security measure
      await prisma.session.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      throw new AuthError(
        "TOKEN_REUSE_DETECTED",
        "Security alert: Refresh token reuse detected. All sessions have been revoked.",
        401
      );
    }

    if (session.expiresAt < new Date()) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      });
      throw new AuthError("SESSION_EXPIRED", "Session has expired. Please sign in again.", 401);
    }

    // If guest user and guest has expired
    if (session.user.kind === "GUEST" && session.user.guestExpiresAt && session.user.guestExpiresAt < new Date()) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      });
      throw new AuthError("GUEST_EXPIRED", "Guest session has expired.", 401);
    }

    // Rotate refresh token: revoke current session and issue a new one
    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() }
    });

    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashRefreshToken(newRefreshToken);
    const expiresAt = session.user.kind === "GUEST" && session.user.guestExpiresAt
      ? session.user.guestExpiresAt
      : getRefreshTokenExpiry();

    const newSession = await prisma.session.create({
      data: {
        userId: session.userId,
        refreshTokenHash: newRefreshTokenHash,
        userAgent: metadata.userAgent ?? session.userAgent,
        ipAddress: metadata.ipAddress ?? session.ipAddress,
        expiresAt
      }
    });

    const accessToken = generateAccessToken({
      userId: session.user.id,
      kind: session.user.kind,
      email: session.user.email,
      username: session.user.username
    });

    return {
      user: toAuthUser(session.user),
      accessToken,
      refreshToken: newRefreshToken,
      sessionId: newSession.id
    };
  }

  static async logout(rawRefreshToken?: string) {
    if (!rawRefreshToken) return;
    const tokenHash = hashRefreshToken(rawRefreshToken);
    await prisma.session.updateMany({
      where: { refreshTokenHash: tokenHash, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  static async logoutAll(userId: string) {
    await prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  static async listSessions(userId: string, currentSessionId?: string): Promise<SessionInfo[]> {
    const sessions = await prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() }
      },
      orderBy: { createdAt: "desc" }
    });

    return sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isCurrent: s.id === currentSessionId
    }));
  }

  static async revokeSession(userId: string, sessionId: string) {
    const session = await prisma.session.findFirst({
      where: { id: sessionId, userId }
    });

    if (!session) {
      throw new AuthError("NOT_FOUND", "Session not found.", 404);
    }

    await prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() }
    });
  }

  static async getCurrentUser(userId: string): Promise<AuthUser> {
    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      throw new AuthError("USER_NOT_FOUND", "User not found.", 404);
    }

    if (user.kind === "GUEST" && user.guestExpiresAt && user.guestExpiresAt < new Date()) {
      throw new AuthError("GUEST_EXPIRED", "Guest session has expired.", 401);
    }

    return toAuthUser(user);
  }
}
