"use client";

import React, { createContext, useContext, ReactNode } from "react";

interface UserData {
  id: string;
  username: string;
  email: string;
  role: string;
  wallet_address: string;
}

interface AuthContextType {
  user: UserData | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  token: string | null;
  login: (token: string, userData: UserData) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Authentication is intentionally disabled in this demo deployment.
  // All routes operate without an auth token, so this provider exposes a
  // static, unauthenticated context and never calls /auth/validate.
  const value: AuthContextType = {
    user: null,
    isAuthenticated: false,
    isLoading: false,
    token: null,
    login: () => void 0,
    logout: () => void 0,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
