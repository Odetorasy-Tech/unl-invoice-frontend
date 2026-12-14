import { createContext, useContext, type ReactNode } from "react";
import { useCurrentUser, type SafeUser } from "@/api-client";

type AuthContextValue = {
  user: SafeUser | null;
  isLoading: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isLoading } = useCurrentUser();

  return (
    <AuthContext.Provider value={{ user: data?.user ?? null, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
