import { useEffect, useRef, useState, useCallback } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ClientToServerEvents,
  PresenceParticipant,
  ProjectFileInfo,
  RoomRole,
  ServerToClientEvents
} from "@ccx/shared";
import { collabApi, getSocketBaseUrl } from "../services/collabApi";

export type PresenceStatus = "connecting" | "connected" | "disconnected" | "error";

export interface UseRoomPresenceOptions {
  roomId: string | undefined;
  enabled: boolean;
  onFileCreated?: (file: ProjectFileInfo) => void;
  onFileUpdated?: (file: ProjectFileInfo) => void;
  onFileDeleted?: (fileId: string) => void;
  onRoleChanged?: (userId: string, role: RoomRole) => void;
  onMemberRemoved?: (userId: string, reason?: string) => void;
  onRoomUpdated?: () => void;
  onRoomClosed?: (reason: string) => void;
}

export function useRoomPresence({
  roomId,
  enabled,
  onFileCreated,
  onFileUpdated,
  onFileDeleted,
  onRoleChanged,
  onMemberRemoved,
  onRoomUpdated,
  onRoomClosed
}: UseRoomPresenceOptions) {
  const [participants, setParticipants] = useState<PresenceParticipant[]>([]);
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>("disconnected");
  const [presenceError, setPresenceError] = useState<string | null>(null);

  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const activeFileRef = useRef<string | null>(null);
  const callbacksRef = useRef({
    onFileCreated,
    onFileUpdated,
    onFileDeleted,
    onRoleChanged,
    onMemberRemoved,
    onRoomUpdated,
    onRoomClosed
  });

  useEffect(() => {
    callbacksRef.current = {
      onFileCreated,
      onFileUpdated,
      onFileDeleted,
      onRoleChanged,
      onMemberRemoved,
      onRoomUpdated,
      onRoomClosed
    };
  }, [
    onFileCreated,
    onFileUpdated,
    onFileDeleted,
    onRoleChanged,
    onMemberRemoved,
    onRoomUpdated,
    onRoomClosed
  ]);

  useEffect(() => {
    if (!roomId || !enabled) {
      setParticipants([]);
      setPresenceStatus("disconnected");
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connectWithFreshTicket = async () => {
      if (cancelled) return;
      setPresenceStatus("connecting");
      setPresenceError(null);

      try {
        const ticketRes = await collabApi.requestTicket(roomId, { purpose: "socket" });
        if (cancelled) return;

        // Clean up previous socket instance before opening a fresh authenticated connection
        if (socketRef.current) {
          socketRef.current.removeAllListeners();
          socketRef.current.disconnect();
          socketRef.current = null;
        }

        const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(getSocketBaseUrl(), {
          autoConnect: false,
          reconnection: false, // Managed manually so every reconnect uses a fresh single-use ticket
          transports: ["websocket", "polling"],
          auth: { ticket: ticketRes.ticket }
        });

        socketRef.current = socket;

        socket.on("connect", () => {
          if (cancelled) return;
          attempt = 0;
          setPresenceStatus("connected");
          setPresenceError(null);
          if (activeFileRef.current) {
            socket.emit("presence:setFile", { fileId: activeFileRef.current });
          }
        });

        socket.on("presence:state", ({ participants: list }) => {
          if (!cancelled) setParticipants(list);
        });

        socket.on("presence:joined", ({ participant }) => {
          if (cancelled) return;
          setParticipants((prev) => {
            const exists = prev.some((p) => p.userId === participant.userId);
            if (exists) {
              return prev.map((p) => (p.userId === participant.userId ? participant : p));
            }
            return [...prev, participant];
          });
        });

        socket.on("presence:updated", ({ participant }) => {
          if (cancelled) return;
          setParticipants((prev) => {
            const exists = prev.some((p) => p.userId === participant.userId);
            if (!exists) return [...prev, participant];
            return prev.map((p) => (p.userId === participant.userId ? participant : p));
          });
        });

        socket.on("presence:left", ({ userId }) => {
          if (cancelled) return;
          setParticipants((prev) => prev.filter((p) => p.userId !== userId));
        });

        socket.on("file:created", ({ file }) => {
          callbacksRef.current.onFileCreated?.(file);
        });

        socket.on("file:updated", ({ file }) => {
          callbacksRef.current.onFileUpdated?.(file);
        });

        socket.on("file:deleted", ({ fileId }) => {
          callbacksRef.current.onFileDeleted?.(fileId);
        });

        socket.on("member:roleChanged", ({ userId, role }) => {
          callbacksRef.current.onRoleChanged?.(userId, role);
        });

        socket.on("member:removed", ({ userId, reason }) => {
          callbacksRef.current.onMemberRemoved?.(userId, reason);
        });

        socket.on("room:updated", () => {
          callbacksRef.current.onRoomUpdated?.();
        });

        socket.on("room:closed", ({ reason }) => {
          callbacksRef.current.onRoomClosed?.(reason);
        });

        socket.on("connect_error", (err) => {
          if (cancelled) return;
          const msg = err.message || "Presence connection failed.";
          if (
            msg.includes("MEMBERSHIP_REVOKED") ||
            msg.includes("FORBIDDEN") ||
            msg.includes("ROOM_UNAVAILABLE") ||
            msg.includes("GUEST_EXPIRED")
          ) {
            setPresenceStatus("error");
            setPresenceError(msg);
            return;
          }
          setPresenceStatus("disconnected");
          scheduleReconnect();
        });

        socket.on("disconnect", (reason) => {
          if (cancelled) return;
          setPresenceStatus("disconnected");
          if (reason === "io server disconnect") {
            // Server explicitly disconnected us (e.g. removed/archived) — retry ticket once to verify
            scheduleReconnect();
          } else {
            scheduleReconnect();
          }
        });

        socket.connect();
      } catch (err: any) {
        if (cancelled) return;
        const status = err?.statusCode;
        if (status === 401 || status === 403 || status === 404 || status === 410) {
          setPresenceStatus("error");
          setPresenceError(err?.message || "Unauthorized for room presence.");
          return;
        }
        setPresenceStatus("disconnected");
        scheduleReconnect();
      }
    };

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer !== null) return;
      attempt += 1;
      const delay = Math.min(5000, 400 * Math.pow(2, Math.min(attempt - 1, 4)));
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connectWithFreshTicket();
      }, delay);
    };

    void connectWithFreshTicket();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [roomId, enabled]);

  const setActiveFile = useCallback((fileId: string | null) => {
    activeFileRef.current = fileId;
    if (socketRef.current?.connected) {
      socketRef.current.emit("presence:setFile", { fileId });
    }
  }, []);

  return {
    participants,
    presenceStatus,
    presenceError,
    setActiveFile
  };
}
