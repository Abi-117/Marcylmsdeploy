import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Role = "student" | "teacher" | "admin";

export interface User {
  _id?: string;
  id?: string;
  name: string;
  email: string;
  role: Role;
  course?: string;
  phone?: string;
  country?: "IN" | "OTHER";
  classType?: "Individual" | "Group";
  unlockedLevels?: string[];
  completedLevels?: string[];
  paymentStatus?: string;
  selectedLevel?: string;
  subscription?: {
    planType?: "monthly" | "quarterly" | "halfYearly" | "annual";
    status?: "inactive" | "active" | "expired";
    currency?: "INR" | "USD";
    validUntil?: string | null;
  };
}

interface AuthState {
  user: User | null;
  token: string | null;
  login: (user: User, token?: string) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(persist((set) => ({
  user: null,
  token: null,
  login: (user, token) => {
    if (token) localStorage.setItem("token", token);
    localStorage.setItem("userId", user._id || user.id || "");
    localStorage.setItem("role", user.role);
    set({ user, token: token || localStorage.getItem("token") });
  },
  logout: () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userId");
    localStorage.removeItem("role");
    set({ user: null, token: null });
  },
}), { name: "ms-auth" }));
