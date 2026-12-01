import React, { useEffect, useState, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { authApi } from "../services/authApi";
import { roomApi } from "../services/roomApi";
import { CreateRoomModal } from "../components/CreateRoomModal";
import { JoinRoomModal } from "../components/JoinRoomModal";
import type { SessionInfo, RoomListItem, RoomDetail } from "@ccx/shared";
import {
  Code2,
  LogOut,
  Shield,
  Laptop,
  Clock,
  Sparkles,
  Users,
  PlusCircle,
  DoorOpen,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  RefreshCw,
  Lock,
  Globe,
  Search,
  ArrowRight
} from "lucide-react";

export const DashboardPage: React.FC = () => {
  const { user, isGuest, logout, logoutAll } = useAuth();
  const navigate = useNavigate();

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isJoinOpen, setIsJoinOpen] = useState(false);

  // Data state
  const [myRooms, setMyRooms] = useState<RoomListItem[]>([]);
  const [publicRooms, setPublicRooms] = useState<RoomListItem[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [publicSearch, setPublicSearch] = useState("");
  const [publicLanguage, setPublicLanguage] = useState("");

  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [isLoadingPublic, setIsLoadingPublic] = useState(false);
  const [isLoadingSessions, setIsLoadingSessions] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchMyRooms = useCallback(async () => {
    try {
      setIsLoadingRooms(true);
      const res = await roomApi.getUserRooms();
      setMyRooms(res.rooms);
    } catch {
      // ignore
    } finally {
      setIsLoadingRooms(false);
    }
  }, []);

  const fetchPublicRooms = useCallback(async () => {
    try {
      setIsLoadingPublic(true);
      const res = await roomApi.getPublicRooms({
        search: publicSearch || undefined,
        language: publicLanguage || undefined
      });
      setPublicRooms(res.rooms);
    } catch {
      // ignore
    } finally {
      setIsLoadingPublic(false);
    }
  }, [publicSearch, publicLanguage]);

  const fetchSessions = useCallback(async () => {
    try {
      setIsLoadingSessions(true);
      const res = await authApi.getSessions();
      setSessions(res.sessions);
    } catch {
      // ignore
    } finally {
      setIsLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void fetchMyRooms();
    void fetchPublicRooms();
    void fetchSessions();
  }, [fetchMyRooms, fetchPublicRooms, fetchSessions]);

  const handleRoomCreated = (room: RoomDetail) => {
    setFeedback(`Room "${room.name}" created! Entering workspace...`);
    navigate(`/rooms/${room.id}`);
  };

  const handleRoomJoined = (room: RoomDetail) => {
    setFeedback(`Joined room "${room.name}"! Entering workspace...`);
    navigate(`/rooms/${room.id}`);
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      setFeedback(null);
      await authApi.revokeSession(sessionId);
      setFeedback("Session revoked successfully.");
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch {
      setError("Failed to revoke session.");
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const handleLogoutAll = async () => {
    if (window.confirm("Are you sure you want to log out of all active devices?")) {
      await logoutAll();
      navigate("/login", { replace: true });
    }
  };

  if (!user) return null;

  const initials = (user.fullName || user.displayName || user.username || "U")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="dashboard-container">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      {/* Top navigation */}
      <nav className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark"><Code2 size={20} /></span>
          <span>code<span className="brand-accent">collaborator</span><span className="brand-x"> X</span></span>
        </Link>
        <div className="nav-center">
          <span className="nav-pill"><span className="live-dot" /> WORKSPACE DASHBOARD</span>
        </div>
        <div className="nav-actions">
          <div className="user-profile-badge">
            <span className={`avatar ${isGuest ? "avatar-green" : "avatar-violet"}`}>
              {initials}
            </span>
            <span className="profile-name">{user.fullName || user.displayName}</span>
            <span className={`badge ${isGuest ? "badge-guest" : "badge-registered"}`}>
              {isGuest ? "GUEST" : "REGISTERED"}
            </span>
          </div>
          <button className="button button-ghost" onClick={handleLogout} title="Sign out">
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </nav>

      <main className="dashboard-content">
        {feedback && (
          <div className="auth-success-banner" role="status">
            <CheckCircle2 size={16} /> <span>{feedback}</span>
          </div>
        )}
        {error && (
          <div className="auth-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        {/* Guest alert if applicable */}
        {isGuest && (
          <div className="guest-alert-banner">
            <AlertTriangle size={18} color="#e5a93c" />
            <div className="guest-alert-text">
              <strong>Temporary Guest Session:</strong> Your session and created rooms expire automatically in 24 hours.
              To retain persistent rooms and access full settings, consider creating a permanent developer account.
            </div>
            <Link to="/register" className="button button-primary btn-sm">
              Register Account
            </Link>
          </div>
        )}

        {/* User Identity Overview */}
        <section className="dashboard-hero-card">
          <div className="identity-left">
            <div className={`user-avatar-large ${isGuest ? "avatar-green" : "avatar-violet"}`}>
              {initials}
            </div>
            <div className="identity-details">
              <div className="identity-title-row">
                <h2>{user.fullName || user.displayName}</h2>
                <span className={`status-badge ${isGuest ? "badge-guest" : "badge-registered"}`}>
                  <Shield size={12} /> {isGuest ? "Guest Access" : "Verified Account"}
                </span>
              </div>
              <p className="identity-subtitle">
                {user.username ? `@${user.username}` : "Guest Identity"}
                {user.email && <> &bull; <span className="email-text">{user.email}</span></>}
                &bull; Member since {new Date(user.createdAt).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="identity-actions" style={{ display: "flex", gap: 10 }}>
            <button className="button button-primary" onClick={() => setIsCreateOpen(true)}>
              <PlusCircle size={15} /> Create Room
            </button>
            <button className="button button-secondary" onClick={() => setIsJoinOpen(true)}>
              <DoorOpen size={15} /> Join by Code
            </button>
            <button className="button button-ghost" onClick={handleLogoutAll} title="Revoke all other device sessions">
              <LogOut size={14} />
            </button>
          </div>
        </section>

        {/* My Collaborative Rooms */}
        <section className="dashboard-section">
          <div className="section-header-row">
            <div>
              <div className="eyebrow"><Sparkles size={12} /> ACTIVE WORKSPACES</div>
              <h3>My Rooms ({myRooms.length})</h3>
              <p>Rooms you own or participate in with role-based permissions.</p>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="button button-ghost btn-sm" onClick={fetchMyRooms}>
                <RefreshCw size={13} className={isLoadingRooms ? "spinner" : ""} /> Refresh
              </button>
              <button className="button button-primary btn-sm" onClick={() => setIsCreateOpen(true)}>
                <PlusCircle size={14} /> New Room
              </button>
            </div>
          </div>

          <div className="workspace-cards-grid">
            {myRooms.length === 0 ? (
              <div className="empty-state-card" style={{ gridColumn: "1 / -1" }}>
                <Code2 size={36} color="#6d7890" />
                <h4>No active rooms yet</h4>
                <p>Create your first real-time collaborative workspace or enter with an invite code.</p>
                <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
                  <button className="button button-primary" onClick={() => setIsCreateOpen(true)}>
                    <PlusCircle size={15} /> Create Room
                  </button>
                  <button className="button button-secondary" onClick={() => setIsJoinOpen(true)}>
                    <DoorOpen size={15} /> Join with Code
                  </button>
                </div>
              </div>
            ) : (
              myRooms.map((room) => (
                <div className="workspace-action-card room-card" key={room.id}>
                  <div className="room-card-header">
                    <span className="room-code-badge">{room.roomCode}</span>
                    <span className={`status-badge ${room.visibility === "PUBLIC" ? "badge-guest" : "badge-registered"}`}>
                      {room.visibility === "PUBLIC" ? <Globe size={11} /> : <Lock size={11} />} {room.visibility}
                    </span>
                  </div>

                  <h4>{room.name}</h4>
                  <p>{room.description || "No description provided."}</p>

                  <div className="room-card-meta">
                    <span className="meta-tag">{room.defaultLanguage}</span>
                    <span className="meta-tag"><Users size={12} /> {room.participantCount}/{room.maxParticipants}</span>
                    {room.myRole && (
                      <span className="meta-tag role-tag">Role: {room.myRole}</span>
                    )}
                  </div>

                  <Link to={`/rooms/${room.id}`} className="button button-primary" style={{ width: "100%", marginTop: "auto" }}>
                    Open Workspace <ArrowRight size={14} />
                  </Link>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Public Rooms Community Discovery */}
        <section className="dashboard-section">
          <div className="section-header-row">
            <div>
              <div className="eyebrow"><Globe size={12} /> COMMUNITY DISCOVERY</div>
              <h3>Public Rooms</h3>
              <p>Explore open coding sessions and collaborate with other developers.</p>
            </div>
            <button className="button button-ghost btn-sm" onClick={fetchPublicRooms}>
              <RefreshCw size={13} className={isLoadingPublic ? "spinner" : ""} /> Refresh
            </button>
          </div>

          <div className="filter-bar">
            <div className="input-wrap filter-search">
              <span className="input-icon"><Search size={15} /></span>
              <input
                type="text"
                placeholder="Search public rooms by name, description, or code..."
                value={publicSearch}
                onChange={(e) => setPublicSearch(e.target.value)}
              />
            </div>
            <select
              className="select-input-sm"
              value={publicLanguage}
              onChange={(e) => setPublicLanguage(e.target.value)}
            >
              <option value="">All Languages</option>
              <option value="typescript">TypeScript</option>
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="html">HTML</option>
              <option value="css">CSS</option>
            </select>
          </div>

          <div className="workspace-cards-grid">
            {publicRooms.length === 0 ? (
              <div className="empty-state-card" style={{ gridColumn: "1 / -1" }}>
                <Globe size={32} color="#6d7890" />
                <p>No matching public rooms found. Be the first to create one!</p>
              </div>
            ) : (
              publicRooms.map((room) => {
                const isMember = myRooms.some((m) => m.id === room.id);
                return (
                  <div className="workspace-action-card room-card" key={room.id}>
                    <div className="room-card-header">
                      <span className="room-code-badge">{room.roomCode}</span>
                      <span className="status-badge badge-guest">
                        <Globe size={11} /> PUBLIC
                      </span>
                    </div>

                    <h4>{room.name}</h4>
                    <p>{room.description || "Open collaboration session."}</p>

                    <div className="room-card-meta">
                      <span className="meta-tag">{room.defaultLanguage}</span>
                      <span className="meta-tag"><Users size={12} /> {room.participantCount}/{room.maxParticipants}</span>
                      <span className="meta-tag">Owner: {room.owner.displayName}</span>
                    </div>

                    <Link
                      to={`/rooms/${room.id}`}
                      className={`button ${isMember ? "button-primary" : "button-secondary"}`}
                      style={{ width: "100%", marginTop: "auto" }}
                    >
                      {isMember ? "Enter Workspace" : "Join Public Room"} <ArrowRight size={14} />
                    </Link>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Active Security Sessions */}
        <section className="dashboard-section">
          <div className="section-header-row">
            <div>
              <div className="eyebrow"><Shield size={12} /> SESSION SECURITY</div>
              <h3>Active Device Sessions</h3>
              <p>Manage active refresh-token sessions across your browsers and devices.</p>
            </div>
            <button
              className="button button-ghost btn-sm"
              onClick={fetchSessions}
              disabled={isLoadingSessions}
              title="Refresh sessions list"
            >
              <RefreshCw size={13} className={isLoadingSessions ? "spinner" : ""} /> Refresh
            </button>
          </div>

          <div className="sessions-table-card">
            {sessions.length === 0 ? (
              <div className="empty-state">
                <Laptop size={32} color="#6d7890" />
                <p>No other active sessions detected.</p>
              </div>
            ) : (
              <div className="sessions-list">
                {sessions.map((sess) => (
                  <div className="session-item" key={sess.id}>
                    <div className="session-icon">
                      <Laptop size={18} />
                    </div>
                    <div className="session-info">
                      <div className="session-title-row">
                        <span className="session-agent">
                          {sess.userAgent ? sess.userAgent.slice(0, 75) : "Standard Web Session"}
                        </span>
                        {sess.isCurrent && (
                          <span className="badge-current-session">CURRENT DEVICE</span>
                        )}
                      </div>
                      <div className="session-metadata">
                        <span>IP: {sess.ipAddress || "127.0.0.1"}</span>
                        <span>&bull;</span>
                        <span><Clock size={11} /> Created {new Date(sess.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="session-action">
                      {!sess.isCurrent && (
                        <button
                          className="button button-ghost button-danger btn-sm"
                          onClick={() => handleRevokeSession(sess.id)}
                          title="Revoke session"
                        >
                          <Trash2 size={14} /> Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Modals */}
      <CreateRoomModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onRoomCreated={handleRoomCreated}
      />
      <JoinRoomModal
        isOpen={isJoinOpen}
        onClose={() => setIsJoinOpen(false)}
        onRoomJoined={handleRoomJoined}
      />
    </div>
  );
};
