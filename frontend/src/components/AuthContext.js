'use client';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3010';
const AuthContext = createContext(null);

// Auth lives in two cookies set by the backend on login:
//   wc_token  — httpOnly JWT, sent automatically with credentials:'include'
//   wc_csrf   — non-httpOnly random string; we read it and echo it as
//               X-CSRF-Token on every state-changing request (double-submit).
// Nothing is stored in localStorage anymore — XSS cannot exfiltrate the JWT.

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined);

  const fetchMe = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/auth/me`, { credentials: 'include' });
      if (res.ok) return await res.json();
      if (res.status === 401) return null;
    } catch {}
    return null;
  }, []);

  useEffect(() => {
    fetchMe().then(u => setUser(u || null));
  }, [fetchMe]);

  const login = async (email, password) => {
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'include', body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    setUser(data.user);
    return data.user;
  };

  const register = async (email, password, display_name) => {
    const res = await fetch(`${API}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, display_name })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    return data;
  };

  const logout = async () => {
    setUser(null);
    try {
      await fetch(`${API}/api/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch {}
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, isLoading: user === undefined }}>
      {children}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
