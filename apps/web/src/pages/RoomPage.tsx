import React, { useEffect, useState, useCallback, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { roomApi } from "../services/roomApi";
import { collabApi } from "../services/collabApi";
import { useAuth } from "../context/AuthContext";
import { useRoomPresence } from "../hooks/useRoomPresence";
import { useYjsFile } from "../hooks/useYjsFile";
import { CollaborativeEditor, type CursorStats } from "../components/CollaborativeEditor";
import type {
  CollabConnectionState,
  ProjectFileInfo,
  RoomDetail,
  RoomInvitationInfo,
  RoomMemberInfo,
  RoomRole
} from "@ccx/shared";
import {
  Code2,
  Users,
  KeyRound,
  Settings,
  Shield,
  Copy,
  Check,
  LogOut,
  ArrowLeft,
  Lock,
  Globe,
  Trash2,
  UserPlus,
  Loader2,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  FileCode2,
  FilePlus2,
  Pencil,
  X,
  Link2,
  Wifi,
  WifiOff,
  CheckCircle2,
  Eye
} from "lucide-react";

const SUPPORTED_LANGUAGES = [
  { value: "typescript", label: "TypeScript", short: "TS" },
  { value: "javascript", label: "JavaScript", short: "JS" },
  { value: "python", label: "Python", short: "PY" },
  { value: "html", label: "HTML", short: "HTML" },
  { value: "css", label: "CSS", short: "CSS" },
  { value: "json", label: "JSON", short: "JSON" }
] as const;

function getLanguageShort(lang: string): string {
  const found = SUPPORTED_LANGUAGES.find((l) => l.value === lang.toLowerCase());
  return found ? found.short : lang.slice(0, 4).toUpperCase();
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function getConnectionMeta(state: CollabConnectionState): {
  label: string;
  syncLabel: string;
  tone: "synced" | "syncing" | "disconnected" | "error";
} {
  switch (state) {
    case "connecting":
      return { label: "Connecting", syncLabel: "Establishing channel...", tone: "syncing" };
    case "connected":
      return { label: "Connected", syncLabel: "Awaiting initial state...", tone: "syncing" };
    case "synchronizing":
      return { label: "Synchronizing", syncLabel: "Syncing CRDT state...", tone: "syncing" };
    case "synced":
      return { label: "Synced", syncLabel: "Document synced", tone: "synced" };
    case "disconnected":
      return { label: "Disconnected", syncLabel: "Reconnecting...", tone: "disconnected" };
    case "error":
      return { label: "Error", syncLabel: "Sync error", tone: "error" };
  }
}

export const RoomPage: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [members, setMembers] = useState<RoomMemberInfo[]>([]);
  const [invitations, setInvitations] = useState<RoomInvitationInfo[]>([]);
  const [files, setFiles] = useState<ProjectFileInfo[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [localLanguageOverride, setLocalLanguageOverride] = useState<Record<string, string>>({});
  const [cursorStats, setCursorStats] = useState<CursorStats>({ line: 1, column: 1, selectionLength: 0 });

  const [activeTab, setActiveTab] = useState<"workspace" | "members" | "invitations" | "settings">("workspace");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedQuickInvite, setCopiedQuickInvite] = useState(false);

  // File Explorer state
  const [showNewFileForm, setShowNewFileForm] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [newFileLang, setNewFileLang] = useState("typescript");
  const [isMutatingFile, setIsMutatingFile] = useState(false);
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Invite generation form state
  const [inviteRole, setInviteRole] = useState<RoomRole>("EDITOR");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteHours, setInviteHours] = useState(48);
  const [generatedInviteLink, setGeneratedInviteLink] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);

  // Settings form state
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editLang, setEditLang] = useState("typescript");
  const [editMaxPart, setEditMaxPart] = useState(10);
  const [editVisibility, setEditVisibility] = useState<"PUBLIC" | "PRIVATE">("PRIVATE");
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const fetchRoomData = useCallback(async () => {
    if (!roomId) return;
    try {
      setIsLoading(true);
      setError(null);
      const res = await roomApi.getRoom(roomId);
      setRoom(res.room);
      setMembers(res.room.members);

      setEditName(res.room.name);
      setEditDesc(res.room.description || "");
      setEditLang(res.room.defaultLanguage);
      setEditMaxPart(res.room.maxParticipants);
      setEditVisibility(res.room.visibility);
      setNewFileLang(res.room.defaultLanguage);

      // Load workspace files if user is an active member
      if (res.room.currentMemberRole) {
        const filesRes = await collabApi.listFiles(res.room.id);
        setFiles(filesRes.files);
        setActiveFileId((current) => {
          if (current && filesRes.files.some((f) => f.id === current)) {
            return current;
          }
          const active = filesRes.files.find((f) => f.isActive) ?? filesRes.files[0];
          return active ? active.id : null;
        });
      }

      if (res.room.currentMemberRole === "OWNER" || res.room.currentMemberRole === "ADMIN") {
        try {
          const invRes = await roomApi.getInvitations(res.room.id);
          setInvitations(invRes.invitations);
        } catch {
          // ignore invitation fetch if not permitted
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to load room details.");
    } finally {
      setIsLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void fetchRoomData();
  }, [fetchRoomData]);

  // Real-time Socket.IO presence & room collaboration events
  const { participants, presenceStatus, setActiveFile } = useRoomPresence({
    roomId: room?.id,
    enabled: Boolean(room?.id && room?.currentMemberRole),
    onFileCreated: (file) => {
      setFiles((prev) => (prev.some((f) => f.id === file.id) ? prev : [...prev, file]));
    },
    onFileUpdated: (file) => {
      setFiles((prev) => prev.map((f) => (f.id === file.id ? file : f)));
    },
    onFileDeleted: (deletedId) => {
      setFiles((prev) => {
        const remaining = prev.filter((f) => f.id !== deletedId);
        setActiveFileId((current) => {
          if (current === deletedId) {
            return remaining[0]?.id ?? null;
          }
          return current;
        });
        return remaining;
      });
    },
    onRoleChanged: (targetUserId, newRole) => {
      setMembers((prev) =>
        prev.map((m) => (m.userId === targetUserId ? { ...m, role: newRole } : m))
      );
      if (user && targetUserId === user.id) {
        setRoom((prev) => (prev ? { ...prev, currentMemberRole: newRole } : prev));
        setFeedback(`Your room role was updated to ${newRole}.`);
      }
    },
    onMemberRemoved: (targetUserId, reason) => {
      setMembers((prev) => prev.filter((m) => m.userId !== targetUserId));
      if (user && targetUserId === user.id) {
        setError(reason || "Your access to this room was revoked.");
        setRoom((prev) => (prev ? { ...prev, currentMemberRole: null } : prev));
      }
    },
    onRoomUpdated: () => {
      void fetchRoomData();
    },
    onRoomClosed: (reason) => {
      setError(reason || "This room has been closed.");
      setRoom((prev) => (prev ? { ...prev, currentMemberRole: null } : prev));
    }
  });

  // Notify presence channel whenever active file changes
  useEffect(() => {
    if (activeFileId) {
      setActiveFile(activeFileId);
    }
  }, [activeFileId, setActiveFile]);

  // Yjs real-time CRDT document sync for the active file
  const {
    handle: yjsHandle,
    connectionState,
    errorMessage: yjsError,
    retryConnection
  } = useYjsFile({
    roomId: room?.currentMemberRole ? room.id : undefined,
    fileId: room?.currentMemberRole ? activeFileId : null,
    user: user ? { id: user.id, displayName: user.displayName } : null,
    role: room?.currentMemberRole ?? null
  });

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? null,
    [files, activeFileId]
  );

  const isOwner = room?.currentMemberRole === "OWNER";
  const isAdmin = room?.currentMemberRole === "ADMIN" || isOwner;
  const canEditCode =
    room?.currentMemberRole === "OWNER" ||
    room?.currentMemberRole === "ADMIN" ||
    room?.currentMemberRole === "EDITOR";

  const activeLanguage = activeFile
    ? localLanguageOverride[activeFile.id] ?? activeFile.language
    : room?.defaultLanguage ?? "typescript";

  const onlineUserIds = useMemo(
    () => new Set(participants.filter((p) => p.online).map((p) => p.userId)),
    [participants]
  );

  const offlineMembers = useMemo(
    () => members.filter((m) => !onlineUserIds.has(m.userId)),
    [members, onlineUserIds]
  );

  const fileNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of files) map.set(f.id, f.path);
    return map;
  }, [files]);

  const copyRoomCode = () => {
    if (!room) return;
    void navigator.clipboard.writeText(room.roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleQuickCopyInvite = async () => {
    if (!room) return;
    try {
      if (generatedInviteLink) {
        await navigator.clipboard.writeText(generatedInviteLink);
        setCopiedQuickInvite(true);
        setTimeout(() => setCopiedQuickInvite(false), 2000);
        return;
      }

      if (isAdmin) {
        const res = await roomApi.createInvitation(room.id, {
          role: "EDITOR",
          expiresInHours: 48
        });
        const link = `${window.location.origin}/invite/${res.invitation.token}`;
        setGeneratedInviteLink(link);
        setInvitations((prev) => [res.invitation, ...prev]);
        await navigator.clipboard.writeText(link);
        setCopiedQuickInvite(true);
        setFeedback("Invite link copied to clipboard!");
        setTimeout(() => setCopiedQuickInvite(false), 2000);
      } else {
        await navigator.clipboard.writeText(room.roomCode);
        setCopiedQuickInvite(true);
        setFeedback("Room code copied to clipboard!");
        setTimeout(() => setCopiedQuickInvite(false), 2000);
      }
    } catch (err: any) {
      setError(err.message || "Failed to copy invite link.");
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room || !newFileName.trim()) return;
    try {
      setIsMutatingFile(true);
      setError(null);
      const res = await collabApi.createFile(room.id, {
        path: newFileName.trim(),
        language: newFileLang
      });
      setFiles((prev) => (prev.some((f) => f.id === res.file.id) ? prev : [...prev, res.file]));
      setActiveFileId(res.file.id);
      setNewFileName("");
      setShowNewFileForm(false);
    } catch (err: any) {
      setError(err.message || "Failed to create file.");
    } finally {
      setIsMutatingFile(false);
    }
  };

  const handleStartRename = (file: ProjectFileInfo) => {
    setRenamingFileId(file.id);
    setRenameValue(file.path);
  };

  const handleConfirmRename = async (fileId: string) => {
    if (!room || !renameValue.trim()) {
      setRenamingFileId(null);
      return;
    }
    try {
      setIsMutatingFile(true);
      setError(null);
      const res = await collabApi.updateFile(room.id, fileId, { path: renameValue.trim() });
      setFiles((prev) => prev.map((f) => (f.id === fileId ? res.file : f)));
      setRenamingFileId(null);
    } catch (err: any) {
      setError(err.message || "Failed to rename file.");
    } finally {
      setIsMutatingFile(false);
    }
  };

  const handleDeleteFile = async (file: ProjectFileInfo) => {
    if (!room) return;
    if (files.length <= 1) {
      setError("Cannot delete the last remaining file in a room.");
      return;
    }
    if (!window.confirm(`Delete "${file.path}"? This will permanently erase its contents.`)) {
      return;
    }
    try {
      setIsMutatingFile(true);
      setError(null);
      await collabApi.deleteFile(room.id, file.id);
      setFiles((prev) => {
        const remaining = prev.filter((f) => f.id !== file.id);
        if (activeFileId === file.id) {
          setActiveFileId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    } catch (err: any) {
      setError(err.message || "Failed to delete file.");
    } finally {
      setIsMutatingFile(false);
    }
  };

  const handleChangeActiveLanguage = async (nextLang: string) => {
    if (!room || !activeFile) return;
    // Immediately update syntax highlighting without touching Y.Doc contents
    setLocalLanguageOverride((prev) => ({ ...prev, [activeFile.id]: nextLang }));
    if (canEditCode) {
      try {
        const res = await collabApi.updateFile(room.id, activeFile.id, { language: nextLang });
        setFiles((prev) => prev.map((f) => (f.id === activeFile.id ? res.file : f)));
      } catch {
        // Keep local highlight override even if save fails
      }
    }
  };

  const handleLeaveRoom = async () => {
    if (!room) return;
    if (room.currentMemberRole === "OWNER") {
      alert("As the room OWNER, you cannot leave directly. Please transfer ownership or delete the room.");
      return;
    }
    if (window.confirm("Are you sure you want to leave this room?")) {
      try {
        await roomApi.leaveRoom(room.id);
        navigate("/dashboard", { replace: true });
      } catch (err: any) {
        setError(err.message || "Failed to leave room.");
      }
    }
  };

  const handleUpdateRole = async (memberId: string, newRole: RoomRole) => {
    if (!room) return;
    try {
      setFeedback(null);
      setError(null);
      await roomApi.updateMemberRole(room.id, memberId, newRole);
      setFeedback("Member role updated successfully.");
      await fetchRoomData();
    } catch (err: any) {
      setError(err.message || "Failed to update role.");
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!room) return;
    if (window.confirm("Remove this member from the room?")) {
      try {
        setFeedback(null);
        setError(null);
        await roomApi.removeMember(room.id, memberId);
        setFeedback("Member removed.");
        setMembers((prev) => prev.filter((m) => m.id !== memberId && m.userId !== memberId));
      } catch (err: any) {
        setError(err.message || "Failed to remove member.");
      }
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    try {
      setIsCreatingInvite(true);
      setError(null);
      const res = await roomApi.createInvitation(room.id, {
        role: inviteRole,
        intendedEmail: inviteEmail.trim() || undefined,
        expiresInHours: Number(inviteHours)
      });
      const link = `${window.location.origin}/invite/${res.invitation.token}`;
      setGeneratedInviteLink(link);
      setInvitations((prev) => [res.invitation, ...prev]);
      setFeedback("Invitation link created successfully!");
    } catch (err: any) {
      setError(err.message || "Failed to create invitation.");
    } finally {
      setIsCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    if (!room) return;
    try {
      await roomApi.revokeInvitation(room.id, invitationId);
      setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
      setFeedback("Invitation revoked.");
    } catch (err: any) {
      setError(err.message || "Failed to revoke invitation.");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!room) return;
    try {
      setIsSavingSettings(true);
      setError(null);
      const res = await roomApi.updateRoom(room.id, {
        name: editName.trim(),
        description: editDesc.trim() || undefined,
        defaultLanguage: editLang,
        maxParticipants: Number(editMaxPart),
        visibility: room.currentMemberRole === "OWNER" ? editVisibility : undefined
      });
      setRoom(res.room);
      setFeedback("Room settings updated successfully.");
    } catch (err: any) {
      setError(err.message || "Failed to save settings.");
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleDeleteRoom = async () => {
    if (!room) return;
    if (window.confirm(`Permanently delete "${room.name}"? This cannot be undone.`)) {
      try {
        await roomApi.deleteRoom(room.id);
        navigate("/dashboard", { replace: true });
      } catch (err: any) {
        setError(err.message || "Failed to delete room.");
      }
    }
  };

  if (isLoading) {
    return (
      <div className="auth-loading-screen">
        <div className="loading-card">
          <span className="brand-mark"><Code2 size={24} /></span>
          <Loader2 className="spinner" size={20} />
          <p>Connecting to collaborative workspace...</p>
        </div>
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="dashboard-container">
        <div className="auth-error-banner" style={{ maxWidth: 600, margin: "80px auto" }}>
          <span>{error}</span>
          <Link to="/dashboard" className="button button-secondary btn-sm" style={{ marginLeft: "auto" }}>
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (!room) return null;

  const connMeta = getConnectionMeta(connectionState);

  return (
    <div className="ide-page-shell">
      {/* Top IDE Toolbar */}
      <header className="ide-topbar">
        <div className="ide-topbar-left">
          <Link to="/dashboard" className="button button-ghost btn-sm" title="Back to Dashboard">
            <ArrowLeft size={14} />
            <span className="hide-sm">Dashboard</span>
          </Link>

          <div className="ide-room-identity">
            <h1 className="ide-room-name">{room.name}</h1>
            <button className="room-code-tag" onClick={copyRoomCode} title="Click to copy room code">
              <span>{room.roomCode}</span>
              {copiedCode ? <Check size={12} color="#57d6a1" /> : <Copy size={12} />}
            </button>
            <span className={`status-badge ${room.visibility === "PUBLIC" ? "badge-guest" : "badge-registered"}`}>
              {room.visibility === "PUBLIC" ? <Globe size={11} /> : <Lock size={11} />}
              {room.visibility}
            </span>
          </div>
        </div>

        {/* Navigation Switcher */}
        <nav className="ide-nav-pills" aria-label="Room sections">
          <button
            className={`ide-nav-pill ${activeTab === "workspace" ? "active" : ""}`}
            onClick={() => setActiveTab("workspace")}
          >
            <Code2 size={14} /> Editor
          </button>
          <button
            className={`ide-nav-pill ${activeTab === "members" ? "active" : ""}`}
            onClick={() => setActiveTab("members")}
          >
            <Users size={14} /> Members ({members.length})
          </button>
          {isAdmin && (
            <button
              className={`ide-nav-pill ${activeTab === "invitations" ? "active" : ""}`}
              onClick={() => setActiveTab("invitations")}
            >
              <KeyRound size={14} /> Invites ({invitations.length})
            </button>
          )}
          {isAdmin && (
            <button
              className={`ide-nav-pill ${activeTab === "settings" ? "active" : ""}`}
              onClick={() => setActiveTab("settings")}
            >
              <Settings size={14} /> Settings
            </button>
          )}
        </nav>

        <div className="ide-topbar-right">
          <button
            className="button button-secondary btn-sm"
            onClick={handleQuickCopyInvite}
            title={isAdmin ? "Generate & copy invite link" : "Copy room code"}
          >
            {copiedQuickInvite ? <Check size={13} color="#57d6a1" /> : <Link2 size={13} />}
            <span className="hide-md">{copiedQuickInvite ? "Copied" : isAdmin ? "Copy Invite" : "Copy Code"}</span>
          </button>

          <span
            className={`ide-conn-pill tone-${connMeta.tone}`}
            title={yjsError || connMeta.syncLabel}
            data-testid="connection-status-pill"
          >
            <span className="ide-conn-dot" />
            {connMeta.label}
          </span>

          <span className="badge badge-registered ide-role-pill">
            <Shield size={11} /> {room.currentMemberRole || "GUEST"}
          </span>

          <span className="room-capacity-indicator" title="Online / Max participants">
            <Users size={13} /> {participants.length}/{room.maxParticipants}
          </span>

          {room.currentMemberRole !== "OWNER" && (
            <button className="button button-ghost button-danger btn-sm" onClick={handleLeaveRoom} title="Leave Room">
              <LogOut size={13} />
            </button>
          )}
        </div>
      </header>

      {/* Alerts */}
      {(feedback || error || yjsError) && (
        <div className="ide-alerts-strip">
          {feedback && (
            <div className="auth-success-banner ide-banner" role="status">
              <span>{feedback}</span>
              <button className="ide-banner-close" onClick={() => setFeedback(null)} aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          )}
          {(error || yjsError) && (
            <div className="auth-error-banner ide-banner" role="alert">
              <span>{error || yjsError}</span>
              {yjsError && (
                <button className="button button-secondary btn-sm" onClick={retryConnection}>
                  <RefreshCw size={12} /> Retry
                </button>
              )}
              {error && (
                <button className="ide-banner-close" onClick={() => setError(null)} aria-label="Dismiss">
                  <X size={14} />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: REAL-TIME IDE WORKSPACE */}
      {activeTab === "workspace" && (
        <div className="ide-workspace-container">
          <div className="ide-grid">
            {/* Left Sidebar: File Explorer */}
            <aside className="ide-sidebar ide-explorer">
              <div className="ide-sidebar-header">
                <span className="ide-sidebar-title">FILES ({files.length})</span>
                {canEditCode && (
                  <button
                    className="ide-icon-btn"
                    onClick={() => setShowNewFileForm((v) => !v)}
                    title="New File"
                    data-testid="new-file-button"
                  >
                    <FilePlus2 size={15} />
                  </button>
                )}
              </div>

              {showNewFileForm && canEditCode && (
                <form className="ide-new-file-form" onSubmit={handleCreateFile}>
                  <input
                    type="text"
                    className="ide-inline-input"
                    placeholder="e.g. utils.ts"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    autoFocus
                    required
                  />
                  <div className="ide-new-file-controls">
                    <select
                      className="ide-inline-select"
                      value={newFileLang}
                      onChange={(e) => setNewFileLang(e.target.value)}
                    >
                      {SUPPORTED_LANGUAGES.map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="button button-primary btn-xs" disabled={isMutatingFile}>
                      Add
                    </button>
                    <button
                      type="button"
                      className="button button-ghost btn-xs"
                      onClick={() => setShowNewFileForm(false)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </form>
              )}

              <div className="ide-file-list ide-scroll">
                {files.map((file) => {
                  const isSelected = file.id === activeFileId;
                  const isRenaming = renamingFileId === file.id;

                  return (
                    <div
                      key={file.id}
                      className={`ide-file-row ${isSelected ? "selected" : ""}`}
                      onClick={() => !isRenaming && setActiveFileId(file.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !isRenaming) setActiveFileId(file.id);
                      }}
                    >
                      <span className={`ide-lang-badge lang-${file.language}`}>
                        {getLanguageShort(file.language)}
                      </span>

                      {isRenaming ? (
                        <input
                          type="text"
                          className="ide-inline-input ide-rename-input"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleConfirmRename(file.id);
                            if (e.key === "Escape") setRenamingFileId(null);
                          }}
                          onBlur={() => void handleConfirmRename(file.id)}
                          autoFocus
                        />
                      ) : (
                        <span className="ide-file-name" title={file.path}>
                          {file.path}
                        </span>
                      )}

                      {canEditCode && !isRenaming && (
                        <div className="ide-file-actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            className="ide-mini-btn"
                            title="Rename file"
                            onClick={() => handleStartRename(file)}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            className="ide-mini-btn danger"
                            title={files.length <= 1 ? "Cannot delete last file" : "Delete file"}
                            disabled={files.length <= 1 || isMutatingFile}
                            onClick={() => void handleDeleteFile(file)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Center: CodeMirror 6 Collaborative Editor */}
            <section className="ide-editor-pane">
              <div className="ide-editor-header">
                <div className="ide-active-file-tab">
                  <FileCode2 size={14} color="#a78bfa" />
                  <span>{activeFile?.path ?? "No file selected"}</span>
                  {!canEditCode && (
                    <span className="ide-readonly-chip" data-testid="readonly-badge">
                      <Eye size={11} /> Read-Only (Viewer)
                    </span>
                  )}
                </div>

                <div className="ide-editor-controls">
                  <label className="ide-lang-label" htmlFor="editor-language-select">
                    Syntax:
                  </label>
                  <select
                    id="editor-language-select"
                    className="ide-lang-select"
                    value={activeLanguage}
                    onChange={(e) => void handleChangeActiveLanguage(e.target.value)}
                    disabled={!activeFile}
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>

                  {connectionState === "error" && (
                    <button className="button button-secondary btn-xs" onClick={retryConnection}>
                      <RefreshCw size={12} /> Reconnect
                    </button>
                  )}
                </div>
              </div>

              <div className="ide-editor-body">
                {activeFile && yjsHandle ? (
                  <CollaborativeEditor
                    docHandle={yjsHandle}
                    language={activeLanguage}
                    readOnly={!canEditCode}
                    onCursorChange={setCursorStats}
                  />
                ) : (
                  <div className="ide-editor-empty">
                    <Loader2 className="spinner" size={22} />
                    <p>Initializing collaborative document...</p>
                  </div>
                )}
              </div>
            </section>

            {/* Right Sidebar: Real-Time Presence & Participants */}
            <aside className="ide-sidebar ide-presence">
              <div className="ide-sidebar-header">
                <span className="ide-sidebar-title">
                  PARTICIPANTS ({participants.length} ONLINE)
                </span>
                <span
                  className={`ide-presence-indicator ${presenceStatus}`}
                  title={`Presence channel: ${presenceStatus}`}
                >
                  {presenceStatus === "connected" ? <Wifi size={13} /> : <WifiOff size={13} />}
                </span>
              </div>

              <div className="ide-presence-list ide-scroll">
                <div className="ide-presence-group-label">ONLINE NOW</div>
                {participants.length === 0 ? (
                  <p className="ide-empty-note">Connecting to room presence...</p>
                ) : (
                  participants.map((p) => {
                    const isSelf = p.userId === user?.id;
                    const viewingFile = p.activeFileId ? fileNameById.get(p.activeFileId) : null;
                    return (
                      <div className="ide-participant-row" key={p.userId}>
                        <div
                          className="ide-avatar"
                          style={{
                            background: `${p.color}28`,
                            borderColor: p.color,
                            color: p.color
                          }}
                        >
                          {getInitials(p.displayName)}
                          <span className="ide-online-dot" />
                        </div>
                        <div className="ide-participant-info">
                          <div className="ide-participant-name-row">
                            <span className="ide-participant-name">
                              {p.displayName}
                              {isSelf && <em className="ide-you-tag"> (you)</em>}
                            </span>
                            <span className={`ide-mini-role role-${p.role.toLowerCase()}`}>
                              {p.role}
                            </span>
                          </div>
                          <div className="ide-participant-meta">
                            <span>{p.username ? `@${p.username}` : "Guest"}</span>
                            {viewingFile && (
                              <>
                                <span>&bull;</span>
                                <span className="ide-viewing-file" title={`Editing ${viewingFile}`}>
                                  {viewingFile}
                                </span>
                              </>
                            )}
                            {p.connections > 1 && (
                              <span className="ide-tab-count">{p.connections} tabs</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {offlineMembers.length > 0 && (
                  <>
                    <div className="ide-presence-group-label" style={{ marginTop: 18 }}>
                      OFFLINE MEMBERS ({offlineMembers.length})
                    </div>
                    {offlineMembers.map((m) => (
                      <div className="ide-participant-row offline" key={m.id}>
                        <div className="ide-avatar offline">
                          {getInitials(m.user.displayName)}
                        </div>
                        <div className="ide-participant-info">
                          <div className="ide-participant-name-row">
                            <span className="ide-participant-name">{m.user.displayName}</span>
                            <span className={`ide-mini-role role-${m.role.toLowerCase()}`}>
                              {m.role}
                            </span>
                          </div>
                          <div className="ide-participant-meta">
                            <span>{m.user.username ? `@${m.user.username}` : "Guest"}</span>
                            <span>&bull;</span>
                            <span>Offline</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>

              <div className="ide-collab-footer-card">
                <div className="ide-collab-metric">
                  <span>Yjs CRDT</span>
                  <strong className={`tone-text-${connMeta.tone}`}>{connMeta.label}</strong>
                </div>
                <div className="ide-collab-metric">
                  <span>Presence</span>
                  <strong className={presenceStatus === "connected" ? "tone-text-synced" : "tone-text-disconnected"}>
                    {presenceStatus === "connected" ? "Live" : presenceStatus}
                  </strong>
                </div>
              </div>
            </aside>
          </div>

          {/* Bottom IDE Status Bar */}
          <footer className="ide-statusbar" data-testid="ide-statusbar">
            <div className="ide-status-left">
              <span className={`ide-status-item tone-text-${connMeta.tone}`}>
                {connectionState === "synced" ? <CheckCircle2 size={12} /> : <Wifi size={12} />}
                {connMeta.label}
              </span>
              <span className="ide-status-sep">|</span>
              <span className="ide-status-item">{connMeta.syncLabel}</span>
              <span className="ide-status-sep">|</span>
              <span className="ide-status-item">
                {canEditCode ? "Collaborative Edit" : "Read-Only Mode"}
              </span>
            </div>

            <div className="ide-status-right">
              <span className="ide-status-item">
                Ln {cursorStats.line}, Col {cursorStats.column}
                {cursorStats.selectionLength > 0 && ` (${cursorStats.selectionLength} selected)`}
              </span>
              <span className="ide-status-sep">|</span>
              <span className="ide-status-item ide-status-lang">{activeLanguage.toUpperCase()}</span>
              <span className="ide-status-sep">|</span>
              <span className="ide-status-item">UTF-8</span>
            </div>
          </footer>
        </div>
      )}

      {/* TAB 2: Members & Role-Based Access Control */}
      {activeTab === "members" && (
        <main className="room-main-layout ide-subpage-scroll">
          <div className="dashboard-section">
            <div className="section-header-row">
              <div>
                <div className="eyebrow"><Shield size={12} /> RBAC PERMISSIONS</div>
                <h3>Room Participants</h3>
                <p>Manage participant access levels and collaborative capabilities. Role changes take effect live.</p>
              </div>
              <div className="rbac-legend">
                <span className="legend-chip"><strong>OWNER</strong>: Full control</span>
                <span className="legend-chip"><strong>ADMIN</strong>: Manage members</span>
                <span className="legend-chip"><strong>EDITOR</strong>: Read/Write code</span>
                <span className="legend-chip"><strong>VIEWER</strong>: Read-only</span>
              </div>
            </div>

            <div className="sessions-table-card">
              <div className="sessions-list">
                {members.map((m) => {
                  const isCurrentTargetOwner = m.role === "OWNER";
                  const isSelf = m.userId === user?.id;
                  const isOnline = onlineUserIds.has(m.userId);
                  const canManageThisUser =
                    isAdmin && !isSelf && (!isCurrentTargetOwner || isOwner);

                  return (
                    <div className="session-item" key={m.id}>
                      <div className="session-icon">
                        <Users size={18} />
                      </div>
                      <div className="session-info">
                        <div className="session-title-row">
                          <span className="session-agent">
                            {m.user.displayName} {m.user.username && `(@${m.user.username})`}
                          </span>
                          <span className={`badge ${m.role === "OWNER" ? "badge-registered" : "badge-guest"}`}>
                            {m.role}
                          </span>
                          {isOnline && <span className="status-chip online"><i /> Online</span>}
                          {isSelf && <span className="badge-current-session">YOU</span>}
                        </div>
                        <div className="session-metadata">
                          <span>Joined {new Date(m.joinedAt).toLocaleDateString()}</span>
                          <span>&bull;</span>
                          <span>Account: {m.user.kind}</span>
                        </div>
                      </div>

                      <div className="session-action" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        {canManageThisUser && (
                          <>
                            <select
                              className="select-input-sm"
                              value={m.role}
                              onChange={(e) => handleUpdateRole(m.id, e.target.value as RoomRole)}
                              title="Change Member Role"
                            >
                              {isOwner && <option value="OWNER">Transfer Ownership</option>}
                              {isOwner && <option value="ADMIN">ADMIN</option>}
                              <option value="EDITOR">EDITOR</option>
                              <option value="VIEWER">VIEWER</option>
                            </select>

                            <button
                              className="button button-ghost button-danger btn-sm"
                              onClick={() => handleRemoveMember(m.id)}
                              title="Remove from room"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </main>
      )}

      {/* TAB 3: Invitations Management */}
      {activeTab === "invitations" && isAdmin && (
        <main className="room-main-layout ide-subpage-scroll">
          <div className="dashboard-section">
            <div className="section-header">
              <div className="eyebrow"><KeyRound size={12} /> SECURE INVITATIONS</div>
              <h3>Generate Access Link</h3>
              <p>Create cryptographically hashed invitation links for private rooms.</p>
            </div>

            <form onSubmit={handleCreateInvite} className="auth-card" style={{ maxWidth: "100%", margin: "0 0 30px" }}>
              <div className="form-row">
                <div className="form-group">
                  <label>Assign Role to Invitee</label>
                  <select
                    className="select-input"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as RoomRole)}
                  >
                    <option value="EDITOR">EDITOR (Read/Write Code)</option>
                    <option value="VIEWER">VIEWER (Read-Only)</option>
                    {isOwner && <option value="ADMIN">ADMIN (Manage Room & Members)</option>}
                  </select>
                </div>

                <div className="form-group">
                  <label>Invitation Expiration</label>
                  <select
                    className="select-input"
                    value={inviteHours}
                    onChange={(e) => setInviteHours(Number(e.target.value))}
                  >
                    <option value={24}>24 Hours</option>
                    <option value={48}>48 Hours (Default)</option>
                    <option value={168}>7 Days</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Intended Email (Optional)</label>
                  <input
                    type="email"
                    className="select-input"
                    placeholder="user@example.com (Locks to this user)"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="button button-primary"
                style={{ marginTop: 14 }}
                disabled={isCreatingInvite}
              >
                <UserPlus size={14} /> {isCreatingInvite ? "Generating..." : "Generate Invitation Link"}
              </button>
            </form>

            {generatedInviteLink && (
              <div className="invite-link-banner">
                <Sparkles size={18} color="#a78bfa" />
                <div style={{ flex: 1 }}>
                  <strong>Secure Invitation Link Generated:</strong>
                  <div className="invite-url-box">{generatedInviteLink}</div>
                </div>
                <button
                  className="button button-primary btn-sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(generatedInviteLink);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 2000);
                  }}
                >
                  {copiedInvite ? <Check size={14} /> : <Copy size={14} />} {copiedInvite ? "Copied" : "Copy Link"}
                </button>
              </div>
            )}

            <div className="section-header-row" style={{ marginTop: 20 }}>
              <h4>Active Invitations ({invitations.length})</h4>
              <button className="button button-ghost btn-sm" onClick={fetchRoomData}>
                <RefreshCw size={12} /> Refresh
              </button>
            </div>

            <div className="sessions-table-card">
              {invitations.length === 0 ? (
                <div className="empty-state">
                  <KeyRound size={28} color="#6d7890" />
                  <p>No active invitations. Create one above to share access.</p>
                </div>
              ) : (
                <div className="sessions-list">
                  {invitations.map((inv) => (
                    <div className="session-item" key={inv.id}>
                      <div className="session-icon">
                        <KeyRound size={18} />
                      </div>
                      <div className="session-info">
                        <div className="session-title-row">
                          <span className="session-agent">Assigned Role: {inv.role}</span>
                          {inv.intendedEmail && (
                            <span className="badge badge-registered">Locked to {inv.intendedEmail}</span>
                          )}
                        </div>
                        <div className="session-metadata">
                          <span>Expires: {new Date(inv.expiresAt).toLocaleString()}</span>
                          <span>&bull;</span>
                          <span>Invited by {inv.inviter.displayName}</span>
                        </div>
                      </div>
                      <div className="session-action">
                        <button
                          className="button button-ghost button-danger btn-sm"
                          onClick={() => handleRevokeInvite(inv.id)}
                        >
                          Revoke
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* TAB 4: Room Settings */}
      {activeTab === "settings" && isAdmin && (
        <main className="room-main-layout ide-subpage-scroll">
          <div className="dashboard-section">
            <div className="section-header">
              <div className="eyebrow"><Settings size={12} /> CONFIGURATION</div>
              <h3>Room Settings</h3>
              <p>Update room parameters, default language, or participant capacity.</p>
            </div>

            <form onSubmit={handleSaveSettings} className="auth-card" style={{ maxWidth: "100%", margin: 0 }}>
              <div className="form-group">
                <label>Room Name</label>
                <div className="input-wrap">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Description</label>
                <div className="input-wrap">
                  <input
                    type="text"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Default Language</label>
                  <select
                    className="select-input"
                    value={editLang}
                    onChange={(e) => setEditLang(e.target.value)}
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Capacity (Max Participants)</label>
                  <input
                    type="number"
                    className="select-input"
                    min={2}
                    max={50}
                    value={editMaxPart}
                    onChange={(e) => setEditMaxPart(Number(e.target.value))}
                  />
                </div>
              </div>

              {isOwner && (
                <div className="form-group">
                  <label>Visibility (Owner Only)</label>
                  <select
                    className="select-input"
                    value={editVisibility}
                    onChange={(e) => setEditVisibility(e.target.value as "PUBLIC" | "PRIVATE")}
                  >
                    <option value="PRIVATE">Private (Invite required)</option>
                    <option value="PUBLIC">Public (Discoverable by community)</option>
                  </select>
                </div>
              )}

              <button
                type="submit"
                className="button button-primary"
                style={{ marginTop: 14 }}
                disabled={isSavingSettings}
              >
                {isSavingSettings ? "Saving..." : "Save Settings"}
              </button>
            </form>

            {isOwner && (
              <div className="danger-zone-card">
                <div className="danger-zone-header">
                  <AlertTriangle size={18} color="#f87171" />
                  <div>
                    <h4>Danger Zone</h4>
                    <p>Permanently delete this room and all associated files and snapshots.</p>
                  </div>
                </div>
                <button className="button button-danger" onClick={handleDeleteRoom}>
                  <Trash2 size={14} /> Delete Room
                </button>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
};
