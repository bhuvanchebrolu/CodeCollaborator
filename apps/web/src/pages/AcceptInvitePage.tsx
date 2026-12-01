import React, { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { roomApi } from "../services/roomApi";
import { useAuth } from "../context/AuthContext";
import { Code2, Loader2, KeyRound } from "lucide-react";

export const AcceptInvitePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;

    if (!isAuthenticated) {
      navigate(`/login?from=/invite/${token}`, { replace: true });
      return;
    }

    if (!token) {
      setError("Missing invitation token.");
      return;
    }

    const accept = async () => {
      try {
        const res = await roomApi.acceptInvitation(token);
        navigate(`/rooms/${res.room.id}`, { replace: true });
      } catch (err: any) {
        setError(err.message || "Failed to accept invitation. It may be expired or revoked.");
      }
    };

    void accept();
  }, [token, isAuthenticated, authLoading, navigate]);

  if (error) {
    return (
      <div className="auth-loading-screen">
        <div className="loading-card" style={{ maxWidth: 440, textAlign: "center" }}>
          <KeyRound size={36} color="#f87171" />
          <h3>Invitation Error</h3>
          <p>{error}</p>
          <Link to="/dashboard" className="button button-primary">
            Return to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-loading-screen">
      <div className="loading-card">
        <span className="brand-mark"><Code2 size={24} /></span>
        <Loader2 className="spinner" size={24} />
        <p>Verifying invitation token & joining room...</p>
      </div>
    </div>
  );
};
