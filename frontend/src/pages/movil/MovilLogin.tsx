import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Smartphone, ShieldCheck, Lock, User, AlertCircle, ArrowRight } from 'lucide-react';
import { authApi } from '../../api/services';
import { useAuthStore } from '../../store/authStore';
import { useMobileStore } from '../../store/mobileStore';

export const MovilLogin: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sesionExpirada = searchParams.get('expired') === '1';
  const { login } = useAuthStore();
  const { codigoDispositivo, vincularTerminal, ejecutarPull } = useMobileStore();

  const isDev = import.meta.env.DEV;
  const [username, setUsername] = useState(isDev ? 'vendedor1' : '');
  const [password, setPassword] = useState(isDev ? 'AgroControl2026*' : '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const data = await authApi.login(username, password);
      login(data.access_token, data.usuario);

      // Vincular terminal y descargar catálogo en background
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

  return (
    <div className="movil-shell min-h-screen w-full bg-slate-950 text-slate-100 flex flex-col justify-center px-5 py-8 max-w-md mx-auto relative overflow-x-hidden">
      <div className="text-center mb-6">
        <div className="bg-white rounded-2xl p-2.5 shadow-lg border border-[#d2e0d4] max-w-[240px] mx-auto mb-4">
          <img
            src="/icons/logo-mendoza.jpg"
            alt="Agroinversiones Mendoza E.I.R.L."
            className="w-full h-auto object-contain rounded-lg"
          />
        </div>
        <h1 className="text-xl font-black tracking-tight text-white">
          Agroinversiones Mendoza
        </h1>
        <p className="text-xs text-slate-400 mt-1 font-medium">
          Módulo de Vendedores y Reparto en Ruta
        </p>

        <div className="inline-flex items-center gap-1.5 bg-slate-900 border border-slate-800 px-3 py-1 rounded-full text-xs font-mono text-emerald-400 mt-3">
          <Smartphone className="w-3.5 h-3.5" />
          <span>{codigoDispositivo}</span>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          {sesionExpirada && !error && (
            <div className="bg-amber-500/20 border border-amber-500/40 rounded-2xl p-3.5 text-xs text-amber-200 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                Tu sesión expiró. Tus ventas y cola offline siguen resguardadas en este dispositivo;
                vuelve a iniciar sesión para sincronizar.
              </span>
            </div>
          )}

          {error && (
            <div className="bg-rose-500/20 border border-rose-500/40 rounded-2xl p-3.5 text-xs text-rose-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Usuario de Ruta
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                <User className="w-5 h-5" />
              </div>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl pl-11 pr-4 py-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                placeholder="Ej. vendedor1"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Contraseña
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                <Lock className="w-5 h-5" />
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-2xl pl-11 pr-4 py-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                placeholder="••••••••"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-black py-4 rounded-2xl text-base shadow-lg shadow-emerald-900/40 active:scale-[0.98] transition-all flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                Ingresando a Ruta...
              </span>
            ) : (
              <>
                <span>Iniciar Jornada en Ruta</span>
                <ArrowRight className="w-5 h-5" />
              </>
            )}
          </button>
        </form>

        {isDev && (
          <div className="mt-5 pt-4 border-t border-slate-800/80 text-center">
            <button
              type="button"
              onClick={() => {
                setUsername('vendedor1');
                setPassword('AgroControl2026*');
              }}
              className="text-xs text-slate-400 hover:text-emerald-400 font-medium underline"
            >
              Usar cuenta de demostración: vendedor1
            </button>
          </div>
        )}
      </div>

      <div className="text-center mt-6">
        <button
          onClick={() => navigate('/')}
          className="text-xs text-slate-400 hover:text-slate-300 flex items-center justify-center gap-1 mx-auto"
        >
          <span>Ir a la consola de administración en PC</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
