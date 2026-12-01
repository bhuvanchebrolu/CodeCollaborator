import React, { useState } from "react";
import { roomApi } from "../services/roomApi";
import { useAuth } from "../context/AuthContext";
import type { RoomDetail, RoomVisibility } from "@ccx/shared";
import { X, Sparkles, Lock, Globe, Code2, AlertTriangle, ArrowRight } from "lucide-react";

interface CreateRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRoomCreated: (room: RoomDetail) => void;
}

export const CreateRoomModal: React.FC<CreateRoomModalProps> = ({
  isOpen,
  onClose,
  onRoomCreated
}) => {
  const { isGuest } = useAuth();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<RoomVisibility>("PRIVATE");
  const [defaultLanguage, setDefaultLanguage] = useState("typescript");
  const [maxParticipants, setMaxParticipants] = useState(10);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || name.trim().length < 2) {
      setError("Room name must be at least 2 characters long.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await roomApi.createRoom({
        name: name.trim(),
        description: description.trim() || undefined,
        visibility,
        defaultLanguage,
        maxParticipants: Number(maxParticipants)
      });
      onRoomCreated(res.room);
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to create room.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-wrap">
            <span className="brand-mark"><Code2 size={18} /></span>
            <div>
              <div className="eyebrow"><Sparkles size={11} /> NEW WORKSPACE</div>
              <h3>Create Coding Room</h3>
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

        {isGuest && (
          <div className="guest-modal-warning">
            <AlertTriangle size={15} color="#e5a93c" />
            <span>Guest notice: Rooms created by guests automatically expire with your 24h guest session.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label htmlFor="roomName">Room Name *</label>
            <div className="input-wrap">
              <input
                id="roomName"
                type="text"
                placeholder="e.g. Fullstack Redesign Session"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
                autoFocus
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="roomDescription">Description (Optional)</label>
            <div className="input-wrap">
              <input
                id="roomDescription"
                type="text"
                placeholder="Brief goal of the collaboration session..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="roomLanguage">Primary Language</label>
              <select
                id="roomLanguage"
                className="select-input"
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value)}
              >
                <option value="typescript">TypeScript</option>
                <option value="javascript">JavaScript</option>
                <option value="python">Python</option>
                <option value="html">HTML</option>
                <option value="css">CSS</option>
                <option value="json">JSON</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="maxParticipants">Capacity (Max Developers)</label>
              <input
                id="maxParticipants"
                type="number"
                className="select-input"
                min={2}
                max={50}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="form-group">
            <label>Access Visibility</label>
            <div className="visibility-options">
              <label className={`visibility-card ${visibility === "PRIVATE" ? "selected" : ""}`}>
                <input
                  type="radio"
                  name="visibility"
                  value="PRIVATE"
                  checked={visibility === "PRIVATE"}
                  onChange={() => setVisibility("PRIVATE")}
                />
                <Lock size={18} />
                <div>
                  <strong>Private (Recommended)</strong>
                  <p>Only invited developers with a token or permission can enter.</p>
                </div>
              </label>

              <label className={`visibility-card ${visibility === "PUBLIC" ? "selected" : ""}`}>
                <input
                  type="radio"
                  name="visibility"
                  value="PUBLIC"
                  checked={visibility === "PUBLIC"}
                  onChange={() => setVisibility("PUBLIC")}
                />
                <Globe size={18} />
                <div>
                  <strong>Public</strong>
                  <p>Listed on community discovery. Any authenticated user or guest can join.</p>
                </div>
              </label>
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="button button-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button button-primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating..." : "Create Room"} <ArrowRight size={15} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
