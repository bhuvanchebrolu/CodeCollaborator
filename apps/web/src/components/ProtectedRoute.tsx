import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Code2, Loader2, ShieldAlert } from "lucide-react";

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="auth-loading-screen">
        <div className="loading-card">
          <span className="brand-mark">
            <Code2 size={24} />
          </span>
          <Loader2 className="spinner" size={20} />
          <p>Verifying secure session...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
};

export const PublicOnlyRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="auth-loading-screen">
        <div className="loading-card">
          <span className="brand-mark">
            <Code2 size={24} />
          </span>
          <Loader2 className="spinner" size={20} />
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

export const RequireRegistered: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isGuest } = useAuth();

  if (isGuest) {
    return (
      <div className="guest-limitation-notice">
        <ShieldAlert size={20} color="#e5a93c" />
        <div>
          <h4>Registered Account Required</h4>
          <p>
            Guest accounts have collaborative coding access. Creating rooms or managing advanced settings
            requires a registered developer account.
          </p>
          <a href="/register" className="button button-primary">
            Create Full Account
          </a>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
