# Code Collaborator X — Architecture and implementation roadmap

## Product decisions

- Authentication: registered accounts plus guest access.
- Rooms: public rooms and private/invite-only rooms.
- UI direction: premium dark developer SaaS.
- Core must remain useful when the AI service is offline.

## Milestone 1 — Foundation (this repository)

- [x] npm workspaces monorepo
- [x] React/Vite TypeScript app shell
- [x] Express/Socket.IO TypeScript app shell
- [x] Shared contracts
- [x] PostgreSQL + Redis local Compose setup
- [x] Prisma schema for users, rooms, projects, files, messages, snapshots and future AI/analytics records
- [x] Environment examples and setup guide
- [ ] First database migration generated locally
- [ ] Verify clean install and local startup on developer machine

## Milestone 2 — Identity and access

- [x] Email/password registration and login
- [x] Password hashing with Argon2id
- [x] Short-lived access token and rotating refresh-token strategy
- [x] Refresh-token reuse detection and session revocation
- [x] Guest identity with constrained permissions and 24h expiry
- [x] User profile, multi-device session list, and session revocation
- [x] Validation (Zod), rate limiting (brute-force protection) and 19 automated tests
- [x] Premium dark UI pages: Login, Register, Guest Entry, Dashboard, and Protected Routes

## Milestone 3 — Rooms and projects

- [x] Create/join public rooms with pagination, search, and language filters
- [x] Private rooms with secure invitation tokens (SHA-256 hashed, role-based, revocable)
- [x] Room ownership, membership and RBAC hierarchy (OWNER, ADMIN, EDITOR, VIEWER)
- [x] Ownership transfer, admin demotion/removal protection, member management
- [x] Room dashboard, active rooms, public room discovery, and full room workspace UI
- [x] Authorization and RBAC middleware enforced on every REST operation
- [x] Ephemeral guest room expiration tied to guest session lifetime
- [x] Comprehensive test suite with 20 room/RBAC integration tests (39 total across test suites)

## Milestone 4 — Real-time foundation

- [x] Ticket-authenticated Socket.IO server for multi-tab participant presence and room events
- [x] Yjs shared CRDT document model (`room:{roomId}:file:{fileId}`)
- [x] Custom authenticated Yjs WebSocket server (`ws` + `y-protocols`) with server-side RBAC enforcement
- [x] Debounced append-only PostgreSQL persistence (`DocumentUpdate`) with transactional compaction into `ProjectFile.yjsState` + `DocumentSnapshot`
- [x] CodeMirror 6 collaborative editor (`y-codemirror.next`) with 6 language compartments, dark theme, folding, search/replace, and live read-only mode
- [x] Yjs awareness protocol for live remote cursors, selections, and participant colors
- [x] Multi-file flat explorer and CRUD APIs (`/api/rooms/:roomId/files`)
- [x] Reconnect, offline merge, security/isolation, and restart recovery tests (50 total automated tests)
- [x] Zero full-document broadcast on keystrokes (binary CRDT deltas only)

## Milestone 5 — IDE experience

- CodeMirror 6 language packages
- Theme selector
- Multi-file explorer and tabs
- Editor settings and formatting
- Chat and participant sidebar
- Accessible responsive layout

## Milestone 6 — Persistence, execution and security

- Persist project files and Yjs updates/snapshots
- Import/export files and ZIP
- Integrate a remote sandboxed execution provider (Judge0 or equivalent)
- stdin, stdout, stderr, exit code and execution limits
- Audit logs, quotas and deployment hardening

## Six advanced features (implement one at a time)

1. Context-aware AI coding assistant — current code, selection, language and execution context.
2. Intelligent collaborative code review — static analysis + AST + LLM explanations.
3. AI debugging/root-cause analysis — source + stderr + stack trace + execution metadata.
4. Contribution analytics — meaningful activity events, not raw keystroke or LOC scoring.
5. AI-generated tests — generated cases executed in a sandbox and reported with evidence.
6. Session memory/version comparison — snapshots, event retrieval and grounded explanations.

## Architectural boundaries

- `apps/web` must not contain secrets or direct database access.
- `apps/api` owns authentication, authorization, rooms, projects and collaboration orchestration.
- Yjs is the source of truth for concurrent document operations; Socket.IO application events are not a replacement for CRDT updates.
- The future AI service is a separate service and must receive only authorized, minimized context.
- Code execution must happen in a separate sandboxed service, never in the API process.
- PostgreSQL is durable storage; Redis is an optimization for ephemeral presence, rate limits and cross-instance coordination.
