import axios from 'axios';
import { useAuthStore } from '../store/authStore';

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const isMovilRoute =
        typeof window !== 'undefined' &&
        window.location.pathname.startsWith('/movil');

      // Limpia únicamente el token de sesión en localStorage sin borrar IndexedDB
      useAuthStore.getState().logout();

      if (typeof window !== 'undefined') {
        if (isMovilRoute) {
          if (!window.location.pathname.startsWith('/movil/login')) {
            window.location.assign('/movil/login?expired=1');
          }
        } else if (window.location.pathname !== '/login') {
          window.location.assign('/login');
        }
      }
    }
    return Promise.reject(error);
  },
);
