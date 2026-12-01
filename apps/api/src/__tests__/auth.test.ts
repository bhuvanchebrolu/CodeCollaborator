import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { prisma } from "../config/prisma.js";

const app = createApp();

describe("Authentication & Identity Management (Milestone 2)", () => {
  const testUser = {
    fullName: "Test Developer",
    username: `testdev_${Date.now()}`,
    email: `testdev_${Date.now()}@example.com`,
    password: "Password123!",
    confirmPassword: "Password123!"
  };

  let registeredAccessToken: string;
  let registeredRefreshToken: string;
  let guestAccessToken: string;
  let guestRefreshToken: string;

  beforeAll(async () => {
    // Ensure clean state for test user email/username if any
    await prisma.user.deleteMany({
      where: {
        OR: [{ email: testUser.email }, { username: testUser.username }]
      }
    });
  });

  afterAll(async () => {
    // Cleanup created test records
    await prisma.user.deleteMany({
      where: {
        OR: [
          { email: testUser.email },
          { username: testUser.username },
          { displayName: "Test Guest User" }
        ]
      }
    });
    await prisma.$disconnect();
  });

  describe("1. User Registration", () => {
    it("should successfully register a new user with valid data", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send(testUser);

      expect(res.status).toBe(201);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe(testUser.email.toLowerCase());
      expect(res.body.user.username).toBe(testUser.username);
      expect(res.body.user.kind).toBe("registered");
      expect(res.body.user.passwordHash).toBeUndefined(); // Never expose password hash
      expect(res.body.accessToken).toBeDefined();

      registeredAccessToken = res.body.accessToken;

      // Check refresh token cookie
      const cookies = res.headers["set-cookie"] as unknown as string[] | undefined;
      expect(cookies).toBeDefined();
      const refreshCookie = Array.isArray(cookies) ? cookies.find((c) => c.startsWith("ccx_refresh_token=")) : undefined;
      expect(refreshCookie).toBeDefined();
      expect(refreshCookie).toContain("HttpOnly");

      if (refreshCookie) {
        registeredRefreshToken = refreshCookie.split(";")[0]?.split("=")[1] ?? "";
      }
    });

    it("should reject registration with duplicate email", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send({
          fullName: "Another Person",
          username: `unique_${Date.now()}`,
          email: testUser.email,
          password: "Password123!",
          confirmPassword: "Password123!"
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("EMAIL_IN_USE");
    });

    it("should reject registration with duplicate username", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send({
          fullName: "Another Person",
          username: testUser.username,
          email: `unique_${Date.now()}@example.com`,
          password: "Password123!",
          confirmPassword: "Password123!"
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("USERNAME_IN_USE");
    });

    it("should reject registration with mismatched passwords", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send({
          fullName: "Test Person",
          username: `valid_user_${Date.now()}`,
          email: `valid_${Date.now()}@example.com`,
          password: "Password123!",
          confirmPassword: "DifferentPassword123!"
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(res.body.error.message).toContain("Passwords do not match");
    });

    it("should reject registration with weak password (missing numbers/symbols)", async () => {
      const res = await request(app)
        .post("/api/auth/register")
        .send({
          fullName: "Test Person",
          username: `valid_user_${Date.now()}`,
          email: `valid_${Date.now()}@example.com`,
          password: "justletterslongenough",
          confirmPassword: "justletterslongenough"
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("2. User Login", () => {
    it("should successfully log in using email", async () => {
      const res = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: testUser.email,
          password: testUser.password
        });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(testUser.email.toLowerCase());
      expect(res.body.accessToken).toBeDefined();
    });

    it("should successfully log in using username", async () => {
      const res = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: testUser.username,
          password: testUser.password
        });

      expect(res.status).toBe(200);
      expect(res.body.user.username).toBe(testUser.username);
      expect(res.body.accessToken).toBeDefined();
    });

    it("should reject login with invalid password", async () => {
      const res = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: testUser.email,
          password: "WrongPassword999!"
        });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
    });

    it("should reject login with non-existent user", async () => {
      const res = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: "nonexistent_dev_user@example.com",
          password: "Password123!"
        });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
    });
  });

  describe("3. Guest Authentication", () => {
    it("should create a temporary guest identity with 24-hour expiration", async () => {
      const res = await request(app)
        .post("/api/auth/guest")
        .send({ displayName: "Test Guest User" });

      expect(res.status).toBe(201);
      expect(res.body.user.displayName).toBe("Test Guest User");
      expect(res.body.user.kind).toBe("guest");
      expect(res.body.user.guestExpiresAt).toBeDefined();
      expect(res.body.accessToken).toBeDefined();

      guestAccessToken = res.body.accessToken;

      const cookies = res.headers["set-cookie"] as unknown as string[] | undefined;
      const refreshCookie = Array.isArray(cookies) ? cookies.find((c) => c.startsWith("ccx_refresh_token=")) : undefined;
      expect(refreshCookie).toBeDefined();

      if (refreshCookie) {
        guestRefreshToken = refreshCookie.split(";")[0]?.split("=")[1] ?? "";
      }
    });

    it("should reject guest creation with empty or short display name", async () => {
      const res = await request(app)
        .post("/api/auth/guest")
        .send({ displayName: "A" });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("4. Protected Routes & User Profile", () => {
    it("should allow access to /api/auth/me with valid Bearer token", async () => {
      const res = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${registeredAccessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user.id).toBeDefined();
      expect(res.body.user.username).toBe(testUser.username);
    });

    it("should reject /api/auth/me without authorization header", async () => {
      const res = await request(app).get("/api/auth/me");

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });

    it("should reject /api/auth/me with malformed token", async () => {
      const res = await request(app)
        .get("/api/auth/me")
        .set("Authorization", "Bearer invalid.jwt.token");

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_TOKEN");
    });
  });

  describe("5. Refresh Token Rotation & Reuse Detection", () => {
    let rotatedRefreshToken: string;

    it("should rotate refresh token and return new credentials", async () => {
      const res = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", [`ccx_refresh_token=${registeredRefreshToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.user.username).toBe(testUser.username);

      const cookies = res.headers["set-cookie"] as unknown as string[] | undefined;
      const refreshCookie = Array.isArray(cookies) ? cookies.find((c) => c.startsWith("ccx_refresh_token=")) : undefined;
      expect(refreshCookie).toBeDefined();

      if (refreshCookie) {
        rotatedRefreshToken = refreshCookie.split(";")[0]?.split("=")[1] ?? "";
      }
      expect(rotatedRefreshToken).not.toBe(registeredRefreshToken);
    });

    it("should detect reuse of an already rotated refresh token and revoke all sessions", async () => {
      // Attacker attempts to reuse the OLD refresh token that was already rotated
      const reuseRes = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", [`ccx_refresh_token=${registeredRefreshToken}`]);

      expect(reuseRes.status).toBe(401);
      expect(reuseRes.body.error.code).toBe("TOKEN_REUSE_DETECTED");

      // Verify that all active sessions for this user were invalidated as a security defense
      const subsequentRefresh = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", [`ccx_refresh_token=${rotatedRefreshToken}`]);

      // The rotated token must now also be revoked due to reuse detection
      expect(subsequentRefresh.status).toBe(401);
    });
  });

  describe("6. Session Management & Logout", () => {
    let newLoginToken: string;
    let newRefreshToken: string;

    beforeAll(async () => {
      // Re-login to get clean session
      const loginRes = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: testUser.username,
          password: testUser.password
        });
      newLoginToken = loginRes.body.accessToken;
      const cookies = loginRes.headers["set-cookie"] as unknown as string[] | undefined;
      const refreshCookie = Array.isArray(cookies) ? cookies.find((c) => c.startsWith("ccx_refresh_token=")) : undefined;
      if (refreshCookie) {
        newRefreshToken = refreshCookie.split(";")[0]?.split("=")[1] ?? "";
      }
    });

    it("should list active sessions for authenticated user", async () => {
      const res = await request(app)
        .get("/api/auth/sessions")
        .set("Authorization", `Bearer ${newLoginToken}`)
        .set("Cookie", [`ccx_refresh_token=${newRefreshToken}`]);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.sessions)).toBe(true);
      expect(res.body.sessions.length).toBeGreaterThanOrEqual(1);
    });

    it("should log out and clear cookies", async () => {
      const res = await request(app)
        .post("/api/auth/logout")
        .set("Cookie", [`ccx_refresh_token=${newRefreshToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      // Verify cookie is cleared
      const cookies = res.headers["set-cookie"] as unknown as string[] | undefined;
      expect(cookies).toBeDefined();
    });

    it("should reject refresh after logout", async () => {
      const res = await request(app)
        .post("/api/auth/refresh")
        .set("Cookie", [`ccx_refresh_token=${newRefreshToken}`]);

      expect(res.status).toBe(401);
    });
  });
});
