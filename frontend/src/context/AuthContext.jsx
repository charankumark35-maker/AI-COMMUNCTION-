import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { getProfile } from "../services/api";
import { saveToken, removeToken, isAuthenticated } from "../services/auth";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true); // true while checking initial auth

  // Fetch current user from /auth/profile
  const fetchUser = useCallback(async () => {
    if (!isAuthenticated()) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const res = await getProfile();
      setUser(res.data);
      return res.data;
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        removeToken();
      }
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUser(); }, [fetchUser]);

  const login = useCallback(async (token) => {
    saveToken(token);
    setLoading(true);
    const profile = await fetchUser();
    if (!profile) {
      throw new Error("Signed in, but could not load your profile from the backend.");
    }
    return profile;
  }, [fetchUser]);

  const logout = () => {
    removeToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, isAuthenticated: !!user }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
};
