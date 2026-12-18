'use client';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { authApi } from '@/lib/api';
import { AUTH_STORE, clearSession, setTokens } from '@/lib/tokens';

interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  organizationId: string;
  propertyId?: string | null;
  employeeId?: string | null;
  mustChangePassword?: boolean;
  property?: { id: string; name: string; timezone: string } | null;
  organization: { id: string; name: string; slug: string; plan: string };
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => void;
  fetchMe: () => Promise<void>;
}

export type { User };
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isLoading: false,
      isAuthenticated: false,

      login: async (email, password) => {
        clearSession();
        set({ user: null, isAuthenticated: false, isLoading: true });
        let data;
        try { ({ data } = await authApi.login(email, password)); } catch (e) { set({ isLoading: false }); throw e; }
        setTokens(data);
        try {
          const { data: me } = await authApi.me();
          set({ user: me, isAuthenticated: true, isLoading: false });
          return me as User;
        } catch (e) {
          set({ isLoading: false });
          throw e;
        }
      },

      logout: () => {
        authApi.logout();
        set({ user: null, isAuthenticated: false });
        clearSession();
      },

      fetchMe: async () => {
        try {
          const { data } = await authApi.me();
          set({ user: data, isAuthenticated: true });
        } catch (e: any) {
          // No answer is not the same as being signed out: keep who is signed in until the server says otherwise
          if (e?.response) set({ user: null, isAuthenticated: false });
        }
      },
    }),
    {
      name: AUTH_STORE,
      storage: createJSONStorage(() => sessionStorage),
      partialize: state => ({ user: state.user, isAuthenticated: state.isAuthenticated }),
    },
  ),
);
