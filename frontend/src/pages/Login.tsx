import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sprout,
  Lock,
  User,
  ArrowRight,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { authApi } from '../api/services';
import { normalizeHttpError } from '../lib/httpError';
import { Alert, Button, ThemeToggle } from '../components/ui';

const IS_DEV_MODE = import.meta.env.DEV;

export const Login: React.FC = () => {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const userTrim = username.trim();
    if (!userTrim || !password) {
      setError('Ingresa tu usuario y contraseña para continuar.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authApi.login(userTrim, password);
      login(res.access_token, res.usuario);
      if (res.usuario.rol === 'VENDEDOR') {
        navigate('/movil');
      } else {
        navigate('/');
      }
    } catch (err) {
      const normalized = normalizeHttpError(err, {
        fallbackMessage: 'Credenciales inválidas. Verifica tu usuario y contraseña.',
      });
      setError(
        normalized.status === 401
          ? 'Usuario o contraseña incorrectos. Verifica tus datos e inténtalo de nuevo.'
          : normalized.message,
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#FBF8F1] dark:bg-[#0B1120] flex flex-col justify-center items-center p-4 font-sans relative transition-colors">
      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle showLabel />
      </div>

      <div className="w-full max-w-[420px] bg-white dark:bg-slate-900 rounded-modal shadow-[var(--shadow-header)] border border-[#ECE8DF] dark:border-slate-800 overflow-hidden">
        {/* Encabezado limpio sin superposiciones */}
        <div className="bg-gradient-to-br from-[#0E3F24] via-[#155B34] to-[#1D7544] px-6 py-7 text-center text-white">
          <div className="w-12 h-12 rounded-card bg-white/15 border border-white/20 flex items-center justify-center mx-auto mb-3">
            <Sprout className="w-6 h-6 text-[#E6F4EC]" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight leading-tight">
            AgroControl <span className="text-[#CBE6D6]">Pro</span>
          </h1>
          <p className="text-xs sm:text-[13px] text-[#CBE6D6] mt-1.5 leading-snug">
            Sistema Administrativo Central – Gestión Comercial &amp; Almacén
          </p>
        </div>

        {/* Formulario accesible */}
        <div className="p-6 space-y-5">
          {error && (
            <Alert variant="danger" title="No se pudo iniciar sesión">
              {error}
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-semibold text-[#0F172A]"
              >
                Usuario del sistema <span className="text-[#B91C1C]">*</span>
              </label>
              <div className="relative">
                <User
                  className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ej. alipio.admin"
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm font-medium text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-field placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-[#0F172A]"
              >
                Contraseña <span className="text-[#B91C1C]">*</span>
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña"
                  className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm font-medium text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-field placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-btn text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={isLoading}
              loadingText="Verificando acceso..."
              rightIcon={<ArrowRight className="w-4 h-4" />}
              className="w-full"
            >
              Ingresar al Sistema
            </Button>
          </form>

          {IS_DEV_MODE && (
            <p className="text-[11px] text-[#64748B] text-center">
              Entorno local activo. Inicia sesión con tus credenciales de prueba asignadas.
            </p>
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#F4F1EA] dark:bg-slate-800/70 border-t border-[#ECE8DF] dark:border-slate-800 flex items-center justify-center gap-2 text-center">
          <ShieldCheck className="w-4 h-4 text-[#166534] dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="text-[11px] text-[#374151] dark:text-slate-300 font-medium">
            Acceso protegido con roles RBAC y sesiones verificadas
          </span>
        </div>
      </div>
    </div>
  );
};
