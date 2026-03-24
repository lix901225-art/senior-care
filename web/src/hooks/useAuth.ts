import { useState, useEffect, useCallback } from 'react';
import type { User } from '../types';
import { getMe, updateMe as apiUpdateMe } from '../lib/api';

interface AuthState {
  user: User | null;
  isLoggedIn: boolean;
  loading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  updateUser: (data: Partial<Pick<User, 'language' | 'region' | 'homeAddress' | 'homeLatitude' | 'homeLongitude' | 'nickname' | 'emergencyName' | 'emergencyPhone' | 'safetyAlertEnabled'>>) => Promise<void>;
  setUser: (user: User) => void;
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('bc_token');
    if (!token) {
      setLoading(false);
      return;
    }
    getMe()
      .then((u) => {
        setUser(u);
      })
      .catch(() => {
        localStorage.removeItem('bc_token');
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback((token: string, u: User) => {
    localStorage.setItem('bc_token', token);
    setUser(u);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('bc_token');
    setUser(null);
    window.location.href = '/login';
  }, []);

  const updateUser = useCallback(async (data: Partial<Pick<User, 'language' | 'region' | 'homeAddress' | 'homeLatitude' | 'homeLongitude' | 'nickname' | 'emergencyName' | 'emergencyPhone' | 'safetyAlertEnabled'>>) => {
    const updated = await apiUpdateMe(data);
    setUser(updated);
  }, []);

  return {
    user,
    isLoggedIn: !!user,
    loading,
    login,
    logout,
    updateUser,
    setUser,
  };
}
