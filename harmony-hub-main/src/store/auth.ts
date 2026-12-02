import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Role =
  | "student"
  | "teacher"
  | "admin";


export interface User {
  _id?: string;
  id?: string;

  name: string;
  email: string;
  role: Role;

  course?: string;

  phone?: string;

  unlockedLevels?: string[];

  completedLevels?: string[];

  paymentStatus?: string;

  selectedLevel?: string;
  classType?: "Individual" | "Group";
  subscription?: {
    planType?: "monthly" | "quarterly" | "halfYearly" | "annual";
    status?: "inactive" | "active" | "expired";
    currency?: "INR" | "USD";
    validUntil?: string | null;
  };
}



interface AuthState {

  user: User | null;

  login: (user: User) => void;

  logout: () => void;

}

export const useAuth =
  create<AuthState>()(

    persist(

      (set) => ({

        user: null,

        login: (user) =>

          set({
            user,
          }),

        logout: () =>

          set({
            user: null,
          }),

      }),

      {
        name: "ms-auth",
      }

    )

  );
