import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [gmail, setGmail] = useState({ configured: false, connected: false, loading: true });
  const [loading, setLoading] = useState(true);
  const [sseConnected, setSseConnected] = useState(false);
  const listenersRef = useRef(new Set());

  const subscribeEvents = useCallback((listener) => {
    listenersRef.current.add(listener);
    return () => listenersRef.current.delete(listener);
  }, []);

  const refreshGmail = useCallback(async () => {
    try {
      const status = await api.getGmailStatus();
      setGmail({ ...status, loading: false });
      return status;
    } catch {
      setGmail({ configured: false, connected: false, loading: false });
      return null;
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data?.user || null);
      if (data?.user) {
        await refreshGmail();
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshGmail]);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  // Global Server-Sent Events stream for real-time campaign & queue updates
  useEffect(() => {
    if (!user) {
      setSseConnected(false);
      return undefined;
    }

    const source = new EventSource('/api/events', { withCredentials: true });
    source.onopen = () => setSseConnected(true);
    source.onerror = () => setSseConnected(false);

    const handleEvent = (eventName) => (e) => {
      let payload = null;
      try {
        payload = e.data ? JSON.parse(e.data) : null;
      } catch {
        payload = null;
      }
      if (eventName === 'gmail:updated') {
        refreshGmail();
      }
      listenersRef.current.forEach((fn) => fn(eventName, payload));
    };

    const eventNames = [
      'campaign:updated',
      'recipient:updated',
      'queue:event',
      'dashboard:updated',
      'gmail:updated',
      'contacts:updated',
    ];
    eventNames.forEach((name) => source.addEventListener(name, handleEvent(name)));

    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [user, refreshGmail]);

  const login = useCallback(
    async (credentials) => {
      const data = await api.login(credentials);
      setUser(data.user);
      await refreshGmail();
      return data;
    },
    [refreshGmail],
  );

  const register = useCallback(
    async (payload) => {
      const data = await api.register(payload);
      setUser(data.user);
      await refreshGmail();
      return data;
    },
    [refreshGmail],
  );

  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
    setGmail({ configured: false, connected: false, loading: false });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        gmail,
        loading,
        sseConnected,
        login,
        register,
        logout,
        refreshAuth,
        refreshGmail,
        subscribeEvents,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
