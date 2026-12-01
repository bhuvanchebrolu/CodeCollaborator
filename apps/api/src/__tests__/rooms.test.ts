import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { prisma } from "../config/prisma.js";

const app = createApp();

describe("Room Management & Role-Based Access Control (Milestone 3)", () => {
  let ownerToken: string;
  let ownerId: string;
  let adminToken: string;
  let adminId: string;
  let editorToken: string;
  let editorId: string;
  let outsiderToken: string;
  let outsiderId: string;
  let guestToken: string;
  let guestId: string;

  let publicRoomId: string;
  let privateRoomId: string;
  let privateRoomCode: string;

  beforeAll(async () => {
    // 1. Create Owner User
    const ownerRes = await request(app)
      .post("/api/auth/register")
      .send({
        fullName: "Owner User",
        username: `owner_${Date.now()}`,
        email: `owner_${Date.now()}@example.com`,
        password: "Password123!",
        confirmPassword: "Password123!"
      });
    ownerToken = ownerRes.body.accessToken;
    ownerId = ownerRes.body.user.id;

    // 2. Create Admin User
    const adminRes = await request(app)
      .post("/api/auth/register")
      .send({
        fullName: "Admin User",
        username: `admin_${Date.now()}`,
        email: `admin_${Date.now()}@example.com`,
        password: "Password123!",
        confirmPassword: "Password123!"
      });
    adminToken = adminRes.body.accessToken;
    adminId = adminRes.body.user.id;

    // 3. Create Editor User
    const editorRes = await request(app)
      .post("/api/auth/register")
      .send({
        fullName: "Editor User",
        username: `editor_${Date.now()}`,
        email: `editor_${Date.now()}@example.com`,
        password: "Password123!",
        confirmPassword: "Password123!"
      });
    editorToken = editorRes.body.accessToken;
    editorId = editorRes.body.user.id;

    // 4. Create Outsider User
    const outsiderRes = await request(app)
      .post("/api/auth/register")
      .send({
        fullName: "Outsider User",
        username: `outsider_${Date.now()}`,
        email: `outsider_${Date.now()}@example.com`,
        password: "Password123!",
        confirmPassword: "Password123!"
      });
    outsiderToken = outsiderRes.body.accessToken;
    outsiderId = outsiderRes.body.user.id;

    // 5. Create Guest User
    const guestRes = await request(app)
      .post("/api/auth/guest")
      .send({ displayName: "Temporary Guest" });
    guestToken = guestRes.body.accessToken;
    guestId = guestRes.body.user.id;
  });

  afterAll(async () => {
    // Cleanup created users and cascading rooms
    await prisma.user.deleteMany({
      where: {
        id: { in: [ownerId, adminId, editorId, outsiderId, guestId] }
      }
    });
    await prisma.$disconnect();
  });

  describe("1. Room Creation & Unique Codes", () => {
    it("should allow a registered user to create a public room and assign OWNER role", async () => {
      const res = await request(app)
        .post("/api/rooms")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          name: "Open Source TypeScript Room",
          description: "A collaborative public workspace",
          visibility: "PUBLIC",
          defaultLanguage: "typescript",
          maxParticipants: 5
        });

      expect(res.status).toBe(201);
      expect(res.body.room).toBeDefined();
      expect(res.body.room.name).toBe("Open Source TypeScript Room");
      expect(res.body.room.roomCode).toMatch(/^ccx-[a-f0-9]+$/);
      expect(res.body.room.visibility).toBe("PUBLIC");
      expect(res.body.room.currentMemberRole).toBe("OWNER");
      expect(res.body.room.participantCount).toBe(1);

      publicRoomId = res.body.room.id;
    });

    it("should allow creating a private room with unique roomCode", async () => {
      const res = await request(app)
        .post("/api/rooms")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          name: "Secret Core Architecture",
          description: "Internal team only",
          visibility: "PRIVATE",
          defaultLanguage: "typescript",
          maxParticipants: 3
        });

      expect(res.status).toBe(201);
      expect(res.body.room.visibility).toBe("PRIVATE");
      expect(res.body.room.roomCode).toBeDefined();
      expect(res.body.room.roomCode).not.toBe(publicRoomId);

      privateRoomId = res.body.room.id;
      privateRoomCode = res.body.room.roomCode;
    });

    it("should allow a guest to create a temporary room inheriting guest expiration", async () => {
      const res = await request(app)
        .post("/api/rooms")
        .set("Authorization", `Bearer ${guestToken}`)
        .send({
          name: "Guest Scratchpad",
          visibility: "PUBLIC",
          defaultLanguage: "javascript"
        });

      expect(res.status).toBe(201);
      expect(res.body.room.expiresAt).toBeDefined();
      expect(new Date(res.body.room.expiresAt).getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe("2. Public Room Discovery & Access", () => {
    it("should list public rooms without requiring authentication", async () => {
      const res = await request(app).get("/api/rooms/public");

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.rooms)).toBe(true);
      const foundPublic = res.body.rooms.find((r: any) => r.id === publicRoomId);
      expect(foundPublic).toBeDefined();

      // Ensure private room is NOT in public listing
      const foundPrivate = res.body.rooms.find((r: any) => r.id === privateRoomId);
      expect(foundPrivate).toBeUndefined();
    });

    it("should filter public rooms by search term", async () => {
      const res = await request(app)
        .get("/api/rooms/public?search=TypeScript");

      expect(res.status).toBe(200);
      expect(res.body.rooms.length).toBeGreaterThanOrEqual(1);
      expect(res.body.rooms[0].name).toContain("TypeScript");
    });
  });

  describe("3. Private Room Protection & IDOR Defense", () => {
    it("should block non-members from viewing private room details (403)", async () => {
      const res = await request(app)
        .get(`/api/rooms/${privateRoomId}`)
        .set("Authorization", `Bearer ${outsiderToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("PRIVATE_ROOM");
    });

    it("should prevent non-members from joining a private room without an invitation (403)", async () => {
      const res = await request(app)
        .post(`/api/rooms/${privateRoomId}/join`)
        .set("Authorization", `Bearer ${outsiderToken}`)
        .send({});

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("INVITATION_REQUIRED");
    });
  });

  describe("4. Invitation System (Creation, Acceptance, Revocation, Expiry)", () => {
    let inviteToken: string;
    let invitationId: string;

    it("should allow OWNER to create an invitation with role ADMIN", async () => {
      const res = await request(app)
        .post(`/api/rooms/${privateRoomId}/invitations`)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          role: "ADMIN",
          expiresInHours: 48
        });

      expect(res.status).toBe(201);
      expect(res.body.invitation.token).toBeDefined();
      expect(res.body.invitation.role).toBe("ADMIN");

      inviteToken = res.body.invitation.token;
      invitationId = res.body.invitation.id;
    });

    it("should allow invitee to accept invitation and receive assigned role", async () => {
      const res = await request(app)
        .post(`/api/invitations/${inviteToken}/accept`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.room.id).toBe(privateRoomId);
      expect(res.body.room.currentMemberRole).toBe("ADMIN");
    });

    it("should allow ADMIN to generate an invitation for EDITOR", async () => {
      const res = await request(app)
        .post(`/api/rooms/${privateRoomId}/invitations`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          role: "EDITOR",
          expiresInHours: 24
        });

      expect(res.status).toBe(201);
      expect(res.body.invitation.role).toBe("EDITOR");

      // Editor accepts
      const acceptRes = await request(app)
        .post(`/api/invitations/${res.body.invitation.token}/accept`)
        .set("Authorization", `Bearer ${editorToken}`);

      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.room.currentMemberRole).toBe("EDITOR");
    });

    it("should allow revoking an invitation and reject subsequent attempts to join", async () => {
      // Create invitation to be revoked
      const invRes = await request(app)
        .post(`/api/rooms/${privateRoomId}/invitations`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "VIEWER" });

      const revokeToken = invRes.body.invitation.token;
      const revokeId = invRes.body.invitation.id;

      // Revoke it
      const delRes = await request(app)
        .delete(`/api/rooms/${privateRoomId}/invitations/${revokeId}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(delRes.status).toBe(200);

      // Attempt to accept revoked invitation
      const acceptRes = await request(app)
        .post(`/api/invitations/${revokeToken}/accept`)
        .set("Authorization", `Bearer ${outsiderToken}`);

      expect(acceptRes.status).toBe(403);
      expect(acceptRes.body.error.code).toBe("INVITATION_REVOKED");
    });
  });

  describe("5. Role-Based Access Control (RBAC) & Escalation Defenses", () => {
    it("should prevent EDITOR from creating invitations (403)", async () => {
      const res = await request(app)
        .post(`/api/rooms/${privateRoomId}/invitations`)
        .set("Authorization", `Bearer ${editorToken}`)
        .send({ role: "VIEWER" });

      expect(res.status).toBe(403);
    });

    it("should prevent EDITOR from updating room settings (403)", async () => {
      const res = await request(app)
        .patch(`/api/rooms/${privateRoomId}`)
        .set("Authorization", `Bearer ${editorToken}`)
        .send({ name: "Hacked by Editor" });

      expect(res.status).toBe(403);
    });

    it("should prevent ADMIN from demoting or removing OWNER (403 Escalation Defense)", async () => {
      const res = await request(app)
        .patch(`/api/rooms/${privateRoomId}/members/${ownerId}/role`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "VIEWER" });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    });

    it("should prevent ADMIN from promoting someone to OWNER (403)", async () => {
      const res = await request(app)
        .patch(`/api/rooms/${privateRoomId}/members/${editorId}/role`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ role: "OWNER" });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    });

    it("should allow OWNER to change member role (e.g. EDITOR to VIEWER)", async () => {
      const res = await request(app)
        .patch(`/api/rooms/${privateRoomId}/members/${editorId}/role`)
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({ role: "VIEWER" });

      expect(res.status).toBe(200);
      expect(res.body.member.role).toBe("VIEWER");
    });
  });

  describe("6. Participant Capacity Limit Enforcement", () => {
    it("should reject joins when room reaches maxParticipants (409 ROOM_FULL)", async () => {
      // Create a room with capacity of 2 (minimum capacity)
      const smallRoomRes = await request(app)
        .post("/api/rooms")
        .set("Authorization", `Bearer ${ownerToken}`)
        .send({
          name: "Duo Pair Programming Room",
          visibility: "PUBLIC",
          maxParticipants: 2
        });

      expect(smallRoomRes.status).toBe(201);
      const smallRoomId = smallRoomRes.body.room.id;

      // Participant 2 (Editor) joins successfully
      const joinRes1 = await request(app)
        .post(`/api/rooms/${smallRoomId}/join`)
        .set("Authorization", `Bearer ${editorToken}`)
        .send({});
      expect(joinRes1.status).toBe(200);

      // Participant 3 (Outsider) tries to join the full room
      const joinRes2 = await request(app)
        .post(`/api/rooms/${smallRoomId}/join`)
        .set("Authorization", `Bearer ${outsiderToken}`)
        .send({});

      expect(joinRes2.status).toBe(409);
      expect(joinRes2.body.error.code).toBe("ROOM_FULL");
    });
  });

  describe("7. Leaving & Room Deletion", () => {
    it("should prevent OWNER from leaving directly without transferring or deleting (400)", async () => {
      const res = await request(app)
        .post(`/api/rooms/${publicRoomId}/leave`)
        .set("Authorization", `Bearer ${ownerToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("OWNER_CANNOT_LEAVE");
    });

    it("should allow a member to leave a room", async () => {
      // First join public room
      await request(app)
        .post(`/api/rooms/${publicRoomId}/join`)
        .set("Authorization", `Bearer ${outsiderToken}`);

      // Now leave
      const leaveRes = await request(app)
        .post(`/api/rooms/${publicRoomId}/leave`)
        .set("Authorization", `Bearer ${outsiderToken}`);

      expect(leaveRes.status).toBe(200);
      expect(leaveRes.body.ok).toBe(true);
    });

    it("should allow OWNER to delete room", async () => {
      const res = await request(app)
        .delete(`/api/rooms/${publicRoomId}`)
        .set("Authorization", `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      // Verify room no longer exists
      const checkRes = await request(app)
        .get(`/api/rooms/${publicRoomId}`)
        .set("Authorization", `Bearer ${ownerToken}`);

      expect(checkRes.status).toBe(404);
    });
  });
});
