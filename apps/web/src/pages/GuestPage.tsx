import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/authApi";
import { Code2, User, ArrowRight, ShieldAlert, Sparkles, Check, Clock } from "lucide-react";

export const GuestPage: React.FC = () => {
  const { loginAsGuest } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!displayName.trim() || displayName.trim().length < 2) {
      setError("Please enter a display name with at least 2 characters.");
      return;
    }

    try {
      setIsSubmitting(true);
      await loginAsGuest(displayName.trim());
      navigate("/dashboard", { replace: true });
    } catch (err: any) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to initialize guest session. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="auth-page-container">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <header className="auth-header">
        <Link to="/" className="brand">
          <span className="brand-mark"><Code2 size={20} /></span>
          <span>code<span className="brand-accent">collaborator</span><span className="brand-x"> X</span></span>
        </Link>
      </header>

      <main className="auth-card">
        <div className="auth-card-top">
          <div className="eyebrow"><Sparkles size={13} /> INSTANT ACCESS</div>
          <h2>Join as a Guest Developer</h2>
          <p>Collaborate in public coding sessions without creating an account.</p>
        </div>

        {error && (
          <div className="auth-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="form-group">
            <label htmlFor="displayName">Your Display Name</label>
            <div className="input-wrap">
              <span className="input-icon"><User size={16} /></span>
              <input
                id="displayName"
                type="text"
                placeholder="e.g. Jordan (Reviewer)"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={50}
                required
                autoFocus
              />
            </div>
            <span className="field-hint">This name will appear on your cursor and messages in rooms.</span>
          </div>

          <div className="guest-disclosure-box">
            <div className="disclosure-heading">
              <ShieldAlert size={15} color="#e5a93c" />
              <span>Guest Session Boundaries</span>
            </div>
            <ul className="disclosure-list">
              <li><Check size={13} color="#57d6a1" /> Join public collaborative rooms and code live</li>
              <li><Check size={13} color="#57d6a1" /> Send messages and view live reviewer suggestions</li>
              <li><Clock size={13} color="#f0a77d" /> Sessions expire automatically after 24 hours</li>
              <li className="dim"><ShieldAlert size={13} color="#9298aa" /> Cannot create or own persistent rooms</li>
            </ul>
          </div>

          <button
            type="submit"
            className="button button-primary auth-submit-btn"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Starting Guest Session..." : "Enter Workspace"} <ArrowRight size={16} />
          </button>
        </form>

        <div className="auth-footer-prompt">
          <span>Need full features?</span>
          <Link to="/register" className="auth-link">
            Create full account
          </Link>
        </div>
      </main>
    </div>
  );
};
