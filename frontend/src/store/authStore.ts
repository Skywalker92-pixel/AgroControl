import { create } from 'zustand';
import { Usuario } from '../types';

const TOKEN_KEY = 'agrocontrol_token';
const USER_KEY = 'agrocontrol_user';

interface AuthState {
  token: string | null;
  usuario: Usuario | null;
  isAuthenticated: boolean;
  login: (token: string, usuario: Usuario, remember?: boolean) => void;
  logout: () => void;
}

function readStoredSession(): { token: string | null; usuario: Usuario | null } {
  try {
    const token = localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
    const userJson = localStorage.getItem(USER_KEY) ?? sessionStorage.getItem(USER_KEY);
    let usuario: Usuario | null = null;
    if (userJson) {
      usuario = JSON.parse(userJson) as Usuario;
    }
    return { token, usuario };
  } catch {
    return { token: null, usuario: null };
  }
}

export const useAuthStore = create<AuthState>((set) => {
  const { token, usuario } = readStoredSession();

  return {
    token,
    usuario,
    isAuthenticated: !!token && !!usuario,
    login: (nextToken, nextUsuario, remember = true) => {
      try {
        if (remember) {
          localStorage.setItem(TOKEN_KEY, nextToken);
          localStorage.setItem(USER_KEY, JSON.stringify(nextUsuario));
          sessionStorage.removeItem(TOKEN_KEY);
          sessionStorage.removeItem(USER_KEY);
        } else {
          sessionStorage.setItem(TOKEN_KEY, nextToken);
          sessionStorage.setItem(USER_KEY, JSON.stringify(nextUsuario));
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(USER_KEY);
        }
      } catch {
        // Fallback silencioso
      }
      set({ token: nextToken, usuario: nextUsuario, isAuthenticated: true });
    },
    logout: () => {
      try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        sessionStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(USER_KEY);
      } catch {
        // ignore
      }
      set({ token: null, usuario: null, isAuthenticated: false });
    },
  };
});
