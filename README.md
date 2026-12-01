# Code Collaborator X

A real-time collaborative development workspace. This repository is the clean Milestone 1 foundation for the web platform and the six planned intelligence features.

## Architecture

```text
Browser (React + Vite)
  ├── REST API ───────────────┐
  ├── Socket.IO client ───────┤
  └── Yjs document layer ─────┤
                              ▼
                    Node.js + Express API
                      ├── Authentication (next milestone)
                      ├── Room/project APIs
                      ├── Socket.IO presence/events
                      ├── Yjs collaboration adapter (next milestone)
                      └── Prisma data access
                              │
                    PostgreSQL + Redis

Future independent service:
Python + FastAPI AI service
  ├── Context-aware assistant
  ├── Hybrid code review
  ├── Root-cause debugging
  ├── Collaboration analytics
  ├── Test generation
  └── Session memory/version intelligence
```

### Monorepo layout

- `apps/web` — React 19, Vite, TypeScript, React Router, Socket.IO client and Yjs dependencies.
- `apps/api` — Express 5, Socket.IO, Prisma and PostgreSQL schema.
- `packages/shared` — shared TypeScript contracts and event names.
- `docker-compose.yml` — local PostgreSQL and Redis.
- `docs/ROADMAP.md` — implementation sequence and feature boundaries.

## Prerequisites

- Node.js 22.12+ (Node 22 LTS recommended)
- npm 10+
- Docker Desktop or Docker Engine with Compose

## Setup

1. Extract this ZIP and open a terminal in `code-collaborator-x`.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create local environment files:

   **Windows PowerShell**
   ```powershell
   Copy-Item apps/api/.env.example apps/api/.env
   Copy-Item apps/web/.env.example apps/web/.env
   ```

   **macOS/Linux**
   ```bash
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env
   ```

4. Start PostgreSQL and Redis:

   ```bash
   npm run infra:up
   ```

5. Generate Prisma Client and create the initial database migration:

   ```bash
   npm run db:generate
   npm run db:migrate
   ```

   Prisma asks for a migration name; use `init`.

6. Start frontend and backend:

   ```bash
   npm run dev
   ```

7. Open:
   - Web app: http://localhost:5173
   - API health: http://localhost:4000/health
   - Prisma Studio: `npm run db:studio`

## Useful commands

```bash
npm run dev              # Run web + API
npm run build            # Build all workspaces
npm run typecheck        # Type-check all workspaces
npm run test             # Run automated test suites (Auth, Rooms/RBAC, CRDT & Collab: 50 tests)
npm run infra:up         # Start PostgreSQL + Redis
npm run infra:down       # Stop PostgreSQL + Redis
npm run db:generate      # Generate Prisma Client
npm run db:migrate       # Create/apply local migration
npm run db:deploy        # Apply migrations in deployment
npm run db:studio        # Open Prisma Studio
```

## Milestone 2 — Authentication & Identity Management

Milestone 2 is fully implemented and verified:
- **Registered User Auth**: Argon2id password hashing, username/email login, validation with Zod.
- **Guest Authentication**: Ephemeral guest identities expiring in 24 hours with clearly scoped permissions.
- **Token Management**: 15-minute access tokens + 7-day rotating refresh tokens stored in HttpOnly SameSite cookies.
- **Security Protections**: Refresh-token reuse detection (automatic invalidation of all sessions on reuse), rate limiting, Helmet, CORS with credentials.
- **Session Management**: Server-side session records in PostgreSQL with multi-device tracking, session revocation, and logout-all.
- **Frontend Experience**: Dark UI pages for Login, Register, Guest Entry, and Dashboard with real-time session lists and route protection.

### Authentication API Endpoints

- `POST /api/auth/register` — Register a new account (`fullName`, `username`, `email`, `password`, `confirmPassword`)
- `POST /api/auth/login` — Sign in with email or username + password
- `POST /api/auth/guest` — Enter workspace as guest (`displayName`)
- `POST /api/auth/refresh` — Rotate refresh token and issue new access token
- `POST /api/auth/logout` — Revoke active session and clear authentication cookies
- `POST /api/auth/logout-all` — Revoke all sessions across all devices (Protected)
- `GET /api/auth/me` — Retrieve verified user profile (Protected)
- `GET /api/auth/sessions` — List active device sessions (Protected)
- `DELETE /api/auth/sessions/:sessionId` — Revoke a specific session (Protected)

## Milestone 3 — Room Management & Role-Based Access Control (RBAC)

Milestone 3 is fully implemented, verified, and integrated:
- **Room Creation & Lifecycle**: Registered users can create persistent rooms; guests can create temporary rooms expiring with their guest session (24h). Status tracking (`ACTIVE`, `ARCHIVED`).
- **Public & Private Rooms**:
  - **Public Rooms**: Discoverable with pagination, title search, language filters, and active participant capacity limits.
  - **Private Rooms**: Invisible to non-members; joined exclusively via invite tokens or direct authorization.
- **Invitation System**: Cryptographically secure, high-entropy tokens hashed with SHA-256 in the database. Supports expiration dates, role specification, intended email verification, single-use acceptance, and instant revocation.
- **Hierarchical RBAC**: Strict backend authorization middleware enforcing role tiers:
  - `OWNER` (Tier 4): Full room control, member removal/role alteration, ownership transfer, deletion, visibility changes.
  - `ADMIN` (Tier 3): Settings management, member invitation, removal of Editors and Viewers. Cannot demote/remove Owner, cannot promote members to Owner, cannot alter other Admins.
  - `EDITOR` (Tier 2): Access workspace, collaborative coding, read and write access.
  - `VIEWER` (Tier 1): Read-only workspace access; cannot edit code or modify settings.
- **Frontend Workspace**:
  - **Dashboard**: "My Rooms" grid, "Public Rooms" discovery feed with live search & language filters, "Create Room Modal" and "Join Room Modal".
  - **Room Workspace (`/rooms/:roomId`)**: Dark-themed tabbed interface featuring Code Workspace, Member Management & Role controls, Invitation Link Generator (with 1-click clipboard copy), and Room Settings / Danger Zone.
  - **Direct Invite Route (`/invite/:token`)**: Auto-validates and accepts invitations before routing into the collaborative workspace.

### Room & Invitation API Endpoints

- `POST /api/rooms` — Create a new room (PUBLIC or PRIVATE, language, max capacity)
- `GET /api/rooms` — List rooms joined or owned by the authenticated user
- `GET /api/rooms/public` — Discover active public rooms (search, language filter, pagination)
- `GET /api/rooms/:roomId` — Retrieve full room details and member list (Members only)
- `PATCH /api/rooms/:roomId` — Update room settings, name, description, default language (ADMIN/OWNER; visibility changes OWNER only)
- `DELETE /api/rooms/:roomId` — Delete/archive room and its memberships (OWNER only)
- `POST /api/rooms/:roomId/join` — Join a room by ID or 8-character room code (checks visibility & capacity)
- `POST /api/rooms/:roomId/leave` — Leave a room (OWNER cannot leave without transferring ownership)
- `GET /api/rooms/:roomId/members` — List room members with roles and activity (Members only)
- `PATCH /api/rooms/:roomId/members/:memberId/role` — Update a member's role or transfer ownership (ADMIN/OWNER with hierarchy checks)
- `DELETE /api/rooms/:roomId/members/:memberId` — Remove a member from room (ADMIN/OWNER with hierarchy checks)
- `POST /api/rooms/:roomId/invitations` — Generate a secure, hashed invitation token (ADMIN/OWNER)
- `GET /api/rooms/:roomId/invitations` — List active invitations for a room (ADMIN/OWNER)
- `DELETE /api/rooms/:roomId/invitations/:invitationId` — Revoke an invitation (ADMIN/OWNER)
- `POST /api/invitations/:token/accept` — Accept invitation and join room with assigned role

## Milestone 4 — Real-Time Foundation & Yjs Collaborative Coding Engine

Milestone 4 is implemented and verified with a clean separation between CRDT document synchronization and room-level presence:
- **Yjs CRDT Sync (`/ws/yjs/room:{roomId}:file:{fileId}`)**: Binary CRDT synchronization (`SyncStep1`, `SyncStep2`, `Update`) via `y-protocols`, Yjs Awareness for live remote cursors/selections, and server-side RBAC enforcement (`VIEWER` updates are rejected server-side with `authProtocol.writePermissionDenied`).
- **Socket.IO Presence & Room Events (`/socket.io`)**: Ticket-authenticated room presence with multi-tab deduplication, active file tracking, live file-tree broadcasts, and instant role-change / member-removal / room-closure notifications.
- **Single-Use WebSocket Tickets**: Short-lived (30s), single-use, room/file-scoped tickets issued via `POST /api/rooms/:roomId/collab/ticket` and atomically consumed on upgrade/handshake (no long-lived JWTs in WebSocket URLs).
- **PostgreSQL Persistence & Compaction**: Debounced append-only binary deltas stored in `DocumentUpdate` and transactionally compacted into `ProjectFile.yjsState`, `ProjectFile.content`, `ProjectFile.version`, and periodic `DocumentSnapshot` records for lossless server restart recovery.
- **CodeMirror 6 IDE Workspace**: Full-height dark IDE layout featuring syntax highlighting for TypeScript, JavaScript, Python, HTML, CSS, and JSON (live language switching without losing Yjs contents), line numbers, folding, bracket matching, search/replace, remote cursors with participant name badges, flat multi-file explorer, online/offline participants panel, and a 6-state connection status bar (`Connecting`, `Connected`, `Synchronizing`, `Synced`, `Disconnected`, `Error`).

### Collaboration & File API Endpoints

- `POST /api/rooms/:roomId/collab/ticket` — Issue a 30s single-use WebSocket ticket (`purpose: "yjs" | "socket"`, `fileId?`)
- `GET /api/rooms/:roomId/files` — List project files in a room (`VIEWER`+)
- `POST /api/rooms/:roomId/files` — Create a file with safe flat filename validation (`EDITOR`+)
- `PATCH /api/rooms/:roomId/files/:fileId` — Rename a file or change its language (`EDITOR`+)
- `DELETE /api/rooms/:roomId/files/:fileId` — Delete a file (prevents removing the last file; `EDITOR`+)

## Environment variables

See `apps/api/.env.example` and `apps/web/.env.example`. Never commit real `.env` files or API credentials.

The Docker Compose credentials are for local development only. Replace them before any deployment.

## Current milestone scope

Milestone 1 supplies the monorepo, application shells, API health endpoint, Socket.IO connection foundation, database schema and local infrastructure. It does **not** yet claim to implement production authentication, room authorization, persisted collaboration or Yjs synchronization. Those are subsequent milestones and are tracked in `docs/ROADMAP.md`.

## Security notes

- Do not expose database credentials or JWT secrets in frontend variables.
- Browser variables prefixed with `VITE_` are public.
- Before deployment, configure HTTPS, secure cookies, CORS allowlists, rate limits, input validation, room authorization and isolated code execution.
- Never execute user-submitted code inside the API process/container.
