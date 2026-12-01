import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/authApi";
import { Code2, Eye, EyeOff, Lock, User, ArrowRight, Sparkles, UserPlus } from "lucide-react";

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = (location.state as any)?.from?.pathname || "/dashboard";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!identifier.trim() || !password) {
      setError("Please enter your username/email and password.");
      return;
    }

    try {
      setIsSubmitting(true);
      await login(identifier, password);
      navigate(from, { replace: true });
    } catch (err: any) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to sign in. Please verify your credentials.");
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
          <div className="eyebrow"><Sparkles size={13} /> WELCOME BACK</div>
          <h2>Sign in to your workspace</h2>
          <p>Access your collaborative rooms, code reviews, and projects.</p>
        </div>

        {error && (
          <div className="auth-error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="form-group">
            <label htmlFor="identifier">Email or Username</label>
            <div className="input-wrap">
              <span className="input-icon"><User size={16} /></span>
              <input
                id="identifier"
                type="text"
                placeholder="developer@example.com or dev_alex"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <div className="input-wrap">
              <span className="input-icon"><Lock size={16} /></span>
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="input-action-btn"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? "Hide password" : "Show password"}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="button button-primary auth-submit-btn"
            disabled={isSubmitting}
          >
            {isSubmitting ? "Signing in..." : "Sign In"} <ArrowRight size={16} />
          </button>
        </form>

        <div className="auth-divider">
          <span>OR</span>
        </div>

        <div className="auth-alternate-actions">
          <Link to="/guest" className="button button-secondary guest-btn">
            Continue as Guest
          </Link>

          <p className="auth-switch-text">
            Don't have an account?{" "}
            <Link to="/register" className="auth-link">
              Create account <UserPlus size={13} />
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
};
