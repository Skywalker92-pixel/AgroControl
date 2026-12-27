import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Preferences } from '@capacitor/preferences';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ShieldCheck,
  Smartphone,
  MessageCircle,
  Phone,
  Copy,
  X,
  KeyRound,
  Headphones,
} from 'lucide-react';
import { toast } from 'sonner';
import { authApi } from '../../api/services';
import { useAuthStore } from '../../store/authStore';
import { useMobileStore } from '../../store/mobileStore';
import {
  buildPasswordResetWhatsAppUrl,
  buildSupportWhatsAppUrl,
  SUPPORT_CONFIG,
} from '../../lib/supportConfig';

const REMEMBER_USER_KEY = 'agrocontrol_movil_remember_user';
const REMEMBER_FLAG_KEY = 'agrocontrol_movil_remember_flag';

export const MovilLogin: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sesionExpirada = searchParams.get('expired') === '1';
  const { isAuthenticated, login } = useAuthStore();
  const { codigoDispositivo, isOnline, vincularTerminal, ejecutarPull } = useMobileStore();

  const isDev = import.meta.env.DEV;
  const [username, setUsername] = useState(isDev ? 'vendedor1' : '');
  const [password, setPassword] = useState(isDev ? 'AgroControl2026*' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [recordarSesion, setRecordarSesion] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bottom Sheets de Seguridad y Soporte Automatrix
  const [sheetResetOpen, setSheetResetOpen] = useState(false);
  const [sheetSoporteOpen, setSheetSoporteOpen] = useState(false);
  const [usuarioReset, setUsuarioReset] = useState('');

  // Si ya hay sesión recordada vigente y no expiró, entrar directo a ruta
  useEffect(() => {
    if (isAuthenticated && !sesionExpirada) {
      navigate('/movil/carga', { replace: true });
    }
  }, [isAuthenticated, sesionExpirada, navigate]);

  // Cargar usuario y preferencia "Recordar sesión" desde almacenamiento nativo Android
  useEffect(() => {
    let mounted = true;
    const loadSavedPrefs = async () => {
      try {
        const [{ value: savedFlag }, { value: savedUser }] = await Promise.all([
          Preferences.get({ key: REMEMBER_FLAG_KEY }),
          Preferences.get({ key: REMEMBER_USER_KEY }),
        ]);
        if (!mounted) return;
        const flag = savedFlag ?? localStorage.getItem(REMEMBER_FLAG_KEY);
        const user = savedUser ?? localStorage.getItem(REMEMBER_USER_KEY);
        if (flag === 'false') {
          setRecordarSesion(false);
        } else if (flag === 'true') {
          setRecordarSesion(true);
        }
        if (user) {
          setUsername(user);
        }
      } catch {
        const user = localStorage.getItem(REMEMBER_USER_KEY);
        if (mounted && user) setUsername(user);
      }
    };
    loadSavedPrefs();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const cleanUser = username.trim();
      const data = await authApi.login(cleanUser, password);

      // Persistir preferencia en Android Preferences + localStorage
      try {
        await Preferences.set({
          key: REMEMBER_FLAG_KEY,
          value: recordarSesion ? 'true' : 'false',
        });
        localStorage.setItem(REMEMBER_FLAG_KEY, recordarSesion ? 'true' : 'false');
        if (recordarSesion) {
          await Preferences.set({ key: REMEMBER_USER_KEY, value: cleanUser });
          localStorage.setItem(REMEMBER_USER_KEY, cleanUser);
        } else {
          await Preferences.remove({ key: REMEMBER_USER_KEY });
          localStorage.removeItem(REMEMBER_USER_KEY);
        }
      } catch {
        // Fallback silencioso
      }

      // Si recordarSesion=true persiste en localStorage; si es false solo dura esta sesión
      login(data.access_token, data.usuario, recordarSesion);

      try {
        await vincularTerminal('Terminal Android Móvil', data.usuario.id);
        await ejecutarPull();
      } catch (syncErr: any) {
        console.warn('Vinculación o descarga en línea postergada:', syncErr.message);
      }

      navigate('/movil/carga');
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          'Error al iniciar sesión. Verifique sus credenciales o conectividad.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopiarTerminal = async () => {
    try {
      await navigator.clipboard.writeText(codigoDispositivo);
      toast.success(`Código ${codigoDispositivo} copiado.`);
    } catch {
      toast.info(`Código de terminal: ${codigoDispositivo}`);
    }
  };

  return (
    <div
      className="min-h-screen w-full relative flex flex-col justify-between px-6 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-x-hidden bg-cover bg-center bg-no-repeat"
      style={{
        backgroundImage: `url('/icons/login-bg-campo.jpg')`,
        backgroundColor: '#0b2214',
      }}
    >
      {/* Scrim muy sutil para legibilidad sin opacar el atardecer */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-black/20 via-black/15 to-black/55 pointer-events-none"
      />

      {/* Contenido principal (centrado y proporcionado en celular y tablet) */}
      <div className="relative z-10 flex-1 flex flex-col justify-center items-center w-full max-w-md mx-auto movil-fade-up">
        {/* Logo Transparente Oficial con delineado blanco tipo sticker (contraste 100% sobre el campo) */}
        <div className="mb-2 text-center w-full relative">
          <img
            src="/icons/logo-mendoza-transparent.png"
            alt="Agroinversiones Mendoza E.I.R.L."
            className="w-56 max-w-[68%] h-auto mx-auto object-contain"
            style={{
              filter:
                'drop-shadow(0 0 1.5px #ffffff) drop-shadow(0 0 3px #ffffff) drop-shadow(0 0 6px rgba(255,255,255,0.95)) drop-shadow(0 6px 14px rgba(0,0,0,0.45))',
            }}
          />

          <h1 className="text-[20px] font-extrabold text-white tracking-tight mt-3 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
            Portal de Socios y Transportistas
          </h1>
          <p className="text-[14px] text-white font-medium mt-0.5 drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]">
            Ingreso al Sistema de Carga
          </p>
        </div>

        {/* Bienvenida */}
        <div className="text-center mt-5 mb-4">
          <h2 className="text-[22px] font-extrabold text-white tracking-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
            Bienvenido
          </h2>
          <p className="text-[13px] text-white/95 font-medium mt-0.5 drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]">
            Inicia sesión para continuar
          </p>
        </div>

        {/* Alertas de sesión expirada / error */}
        <div className="w-full space-y-2.5 mb-3">
          {sesionExpirada && !error && (
            <div className="bg-amber-950/85 backdrop-blur-md border border-amber-400/50 rounded-2xl p-3 text-xs text-amber-100 flex items-start gap-2 shadow-lg">
              <ShieldCheck className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
              <span>
                Tu sesión expiró. Tus ventas offline siguen seguras en este equipo; vuelve a ingresar para sincronizar.
              </span>
            </div>
          )}

          {error && (
            <div className="bg-rose-950/90 backdrop-blur-md border border-rose-400/50 rounded-2xl p-3 text-xs text-rose-100 flex items-start gap-2 shadow-lg">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-300 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Formulario con inputs frosted-glass blancos */}
        <form onSubmit={handleSubmit} className="w-full space-y-3.5">
          {/* Campo Usuario */}
          <label className="block bg-white/95 backdrop-blur-md rounded-2xl px-4 py-2.5 shadow-xl border border-white focus-within:ring-2 focus-within:ring-[#22C55E] transition-all">
            <div className="flex items-center gap-3">
              <User className="w-5 h-5 text-[#0F291E] stroke-[2.2] shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="block text-xs font-extrabold text-[#0F291E] leading-tight">
                  Usuario
                </span>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ingresa tu usuario"
                  className="w-full bg-transparent text-black placeholder:text-slate-600 placeholder:font-semibold text-[15px] font-bold focus:outline-none mt-0.5"
                />
              </div>
            </div>
          </label>

          {/* Campo Contraseña */}
          <label className="block bg-white/95 backdrop-blur-md rounded-2xl px-4 py-2.5 shadow-xl border border-white focus-within:ring-2 focus-within:ring-[#22C55E] transition-all">
            <div className="flex items-center gap-3">
              <Lock className="w-5 h-5 text-[#0F291E] stroke-[2.2] shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="block text-xs font-extrabold text-[#0F291E] leading-tight">
                  Contraseña
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent text-black placeholder:text-slate-600 placeholder:font-bold text-[15px] font-bold focus:outline-none mt-0.5"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-xl text-[#0F291E] hover:bg-slate-200/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#15803D]"
              >
                {showPassword ? (
                  <Eye className="w-5 h-5 stroke-[2.2]" />
                ) : (
                  <EyeOff className="w-5 h-5 stroke-[2.2]" />
                )}
              </button>
            </div>
          </label>

          {/* Recordar sesión / Olvidaste tu contraseña */}
          <div className="flex items-center justify-between pt-0.5 px-1 text-xs text-white">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
              <input
                type="checkbox"
                checked={recordarSesion}
                onChange={(e) => setRecordarSesion(e.target.checked)}
                className="w-4 h-4 rounded border-white/80 bg-black/30 accent-[#0F7E3D]"
              />
              <span className="font-semibold">Recordar sesión</span>
            </label>

            <button
              type="button"
              onClick={() => {
                setUsuarioReset(username);
                setSheetResetOpen(true);
              }}
              className="underline font-semibold text-white/95 hover:text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
            >
              ¿Olvidaste tu contraseña?
            </button>
          </div>

          {/* CTA Principal */}
          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[50px] mt-2 py-3 px-6 rounded-xl bg-[#0F7E3D] hover:bg-[#0C6A32] active:scale-[0.98] disabled:opacity-60 text-white font-extrabold text-sm tracking-wide uppercase shadow-xl shadow-black/40 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          >
            {loading ? 'Ingresando al Portal...' : 'INGRESAR AL PORTAL'}
          </button>
        </form>

        {/* Soporte + Código de Terminal */}
        <div className="mt-4 text-center space-y-2.5">
          <p className="text-xs text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
            ¿Problemas para ingresar?{' '}
            <button
              type="button"
              onClick={() => setSheetSoporteOpen(true)}
              className="underline font-bold text-white"
            >
              Contacta a soporte
            </button>
          </p>

          <button
            type="button"
            onClick={handleCopiarTerminal}
            title="Tocar para copiar código de terminal"
            className="inline-flex items-center gap-1.5 bg-black/45 backdrop-blur-sm border border-white/25 px-3 py-1 rounded-full text-[11px] font-mono text-white/95 active:scale-95 transition-transform"
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-300" />
            <span>{codigoDispositivo}</span>
          </button>
        </div>
      </div>

      {/* Pie de marca */}
      <footer className="relative z-10 text-center pt-5">
        <p className="text-[11px] font-extrabold tracking-widest text-white/95 uppercase drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          SISTEMA DESARROLLADO POR AUTOMATRIX
        </p>
      </footer>

      {/* ========================================================================= */}
      {/* BOTTOM SHEET 1: RESTABLECIMIENTO BLINDADO DE CONTRASEÑA (AUTOMATRIX)      */}
      {/* ========================================================================= */}
      {sheetResetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-sheet-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 movil-backdrop-enter"
          onClick={() => setSheetResetOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1B26] border border-[#173A47] text-[#EEFAF6] shadow-2xl overflow-hidden movil-sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-[#0B1F33] to-[#0D5C46] border-b border-[#38BDF8]/40">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center text-[#34D399]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="reset-sheet-title" className="text-sm font-black text-white">
                    Recuperar Contraseña
                  </h3>
                  <p className="text-[11px] text-[#C5E3DA]">
                    Verificación blindada · Soporte {SUPPORT_CONFIG.brandName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSheetResetOpen(false)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-white/80 hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3.5">
              <div className="p-3 rounded-xl bg-[#06131C] border border-[#173A47] text-xs text-[#C5E3DA] flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#34D399] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Por seguridad de inventario y caja, el cambio de clave se autoriza únicamente previa verificación de identidad con{' '}
                  <strong className="text-white">Soporte {SUPPORT_CONFIG.brandName}</strong> o el Administrador.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#C5E3DA] mb-1.5">
                  Confirma tu usuario asignado
                </label>
                <input
                  type="text"
                  value={usuarioReset}
                  onChange={(e) => setUsuarioReset(e.target.value)}
                  placeholder="Ej. vendedor1"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#06131C] border border-[#173A47] text-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#34D399]"
                />
              </div>

              <a
                href={buildPasswordResetWhatsAppUrl({
                  username: usuarioReset,
                  codigoDispositivo,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#25D366] hover:bg-[#1fbd5b] text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Solicitar Restablecimiento por WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* BOTTOM SHEET 2: MESA DE AYUDA / CONTACTO SOPORTE AUTOMATRIX               */}
      {/* ========================================================================= */}
      {sheetSoporteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-sheet-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 movil-backdrop-enter"
          onClick={() => setSheetSoporteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1B26] border border-[#173A47] text-[#EEFAF6] shadow-2xl overflow-hidden movil-sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-[#0B1F33] to-[#0D5C46] border-b border-[#38BDF8]/40">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center text-[#38BDF8]">
                  <Headphones className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="support-sheet-title" className="text-sm font-black text-white">
                    Soporte Técnico {SUPPORT_CONFIG.brandName}
                  </h3>
                  <p className="text-[11px] text-[#C5E3DA]">
                    Atención directa · APK v{SUPPORT_CONFIG.appVersion}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSheetSoporteOpen(false)}
                aria-label="Cerrar soporte"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-white/80 hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="p-3 rounded-xl bg-[#06131C] border border-[#173A47] flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-[#82ABA3] block">Código de tu Terminal</span>
                  <span className="font-mono font-bold text-[#38BDF8]">{codigoDispositivo}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopiarTerminal}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0B1B26] border border-[#173A47] text-[#EEFAF6] font-bold text-xs flex items-center gap-1.5 active:scale-95"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </button>
              </div>

              <a
                href={buildSupportWhatsAppUrl({
                  username,
                  codigoDispositivo,
                  isOnline,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#25D366] hover:bg-[#1fbd5b] text-slate-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Escribir por WhatsApp ({SUPPORT_CONFIG.phoneDisplay})</span>
              </a>

              <a
                href={`tel:${SUPPORT_CONFIG.phoneTel}`}
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-extrabold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <Phone className="w-4 h-4" />
                <span>Llamar Directo (sin necesidad de datos)</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
