import type { AuthResponse, AuthUser, SessionInfo } from "@ccx/shared";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

interface ApiErrorResponse {
  error?: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string }>;
  };
}

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
    public readonly details?: Array<{ field: string; message: string }>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function handleResponse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & ApiErrorResponse;
  if (!response.ok) {
    const error = data?.error;
    throw new ApiError(
      error?.code || "REQUEST_FAILED",
      error?.message || "An error occurred with your request.",
      response.status,
      error?.details
    );
  }
  return data as T;
}

// Request with automatic Authorization header and single silent refresh on 401
export async function fetchWithAuth<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE}${endpoint}`;
  const headers = new Headers(options.headers || {});
  headers.set("Content-Type", "application/json");

  if (inMemoryAccessToken) {
    headers.set("Authorization", `Bearer ${inMemoryAccessToken}`);
  }

  let response = await fetch(url, {
    ...options,
    headers,
    credentials: "include"
  });

  if (response.status === 401 && !endpoint.includes("/auth/refresh") && !endpoint.includes("/auth/login")) {
    try {
      const refreshResult = await authApi.refresh();
      setAccessToken(refreshResult.accessToken);

      headers.set("Authorization", `Bearer ${refreshResult.accessToken}`);
      response = await fetch(url, {
        ...options,
        headers,
        credentials: "include"
      });
    } catch {
      setAccessToken(null);
    }
  }

  return handleResponse<T>(response);
}

export const authApi = {
  async register(data: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    confirmPassword: string;
  }): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      credentials: "include"
    });
    return handleResponse<AuthResponse>(response);
  },

  async login(data: { identifier: string; password: string }): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      credentials: "include"
    });
    return handleResponse<AuthResponse>(response);
  },

  async guest(data: { displayName: string }): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE}/api/auth/guest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      credentials: "include"
    });
    return handleResponse<AuthResponse>(response);
  },

  async refresh(): Promise<AuthResponse> {
    const response = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include"
    });
    return handleResponse<AuthResponse>(response);
  },

  async logout(): Promise<{ ok: boolean; message: string }> {
    const response = await fetch(`${API_BASE}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include"
    });
    setAccessToken(null);
    return handleResponse<{ ok: boolean; message: string }>(response);
  },

  async logoutAll(): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>("/api/auth/logout-all", {
      method: "POST"
    });
  },

  async getMe(): Promise<{ user: AuthUser }> {
    return fetchWithAuth<{ user: AuthUser }>("/api/auth/me");
  },

  async getSessions(): Promise<{ sessions: SessionInfo[] }> {
    return fetchWithAuth<{ sessions: SessionInfo[] }>("/api/auth/sessions");
  },

  async revokeSession(sessionId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/auth/sessions/${sessionId}`, {
      method: "DELETE"
    });
  }
};
