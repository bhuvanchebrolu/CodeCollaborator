import React, { useState } from "react";
import { roomApi } from "../services/roomApi";
import type { RoomDetail } from "@ccx/shared";
import { X, DoorOpen, KeyRound, Sparkles, ArrowRight } from "lucide-react";

interface JoinRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRoomJoined: (room: RoomDetail) => void;
}

export const JoinRoomModal: React.FC<JoinRoomModalProps> = ({
  isOpen,
  onClose,
  onRoomJoined
}) => {
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = identifier.trim();
    if (!trimmed) {
      setError("Please provide a room code or invitation token.");
      return;
    }

    try {
      setIsSubmitting(true);
      let room: RoomDetail;

      // Extract token if user pasted full URL (e.g. /invite/:token)
      if (trimmed.includes("/invite/") || trimmed.length === 64) {
        const token = trimmed.includes("/invite/")
          ? trimmed.split("/invite/")[1].split("?")[0].trim()
          : trimmed;
        const res = await roomApi.acceptInvitation(token);
        room = res.room;
      } else {
        // Direct room code or ID
        const res = await roomApi.joinRoom(trimmed);
        room = res.room;
      }

      onRoomJoined(room);
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to join room. Verify the code or invitation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <span className="brand-mark"><DoorOpen size={18} /></span>
            <div>
              <div className="eyebrow"><Sparkles size={11} /> COLLABORATION</div>
              <h3>Join Coding Room</h3>
            </div>
          </div>
          <button className="modal-close-btn" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>

        {error && (
          <div className="auth-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="roomIdentifier">Room Code or Invitation Link/Token</label>
            <div className="input-wrap">
              <span className="input-icon"><KeyRound size={16} /></span>
              <input
                id="roomIdentifier"
                type="text"
                placeholder="e.g. ccx-3b9e1a or paste invite URL"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoFocus
              />
            </div>
            <span className="field-hint">
              Enter the unique room code (for public rooms) or your private invitation token/link.
            </span>
          </div>

          <div className="modal-actions">
            <button type="button" className="button button-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button button-primary" disabled={isSubmitting}>
              {isSubmitting ? "Joining..." : "Enter Room"} <ArrowRight size={15} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
