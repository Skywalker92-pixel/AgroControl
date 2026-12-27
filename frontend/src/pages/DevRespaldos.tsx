import React, { useState } from 'react';
import {
  ShieldCheck,
  Database,
  Lock,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  KeyRound,
} from 'lucide-react';
import { sistemaApi } from '../api/services';

interface BackupRun {
  id: number;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  run_number: number;
}

interface RespaldosPayload {
  sistema: string;
  timestamp: string;
  cifrado: string;
  frecuencia: string;
  retencion_dias: number;
  base_datos: {
    connected: boolean;
    latencyMs: number;
    databaseSizePretty: string | null;
  };
  github_actions: {
    estado: 'CONNECTED' | 'UNCONFIGURED' | 'ERROR';
    workflow: string;
    ultimas_ejecuciones: BackupRun[];
  };
}

/**
 * Ruta oculta exclusiva de desarrolladores ProFarm / Automatrix (RF-130).
 * No aparece en el Sidebar ni guarda la clave en localStorage.
 */
export const DevRespaldos: React.FC = () => {
  const [devKey, setDevKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RespaldosPayload | null>(null);

  const handleConsultar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!devKey.trim()) {
      setError('Ingrese la clave secreta de desarrollador.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await sistemaApi.consultarRespaldos(devKey.trim());
      setData(res);
    } catch (err: any) {
      setData(null);
      const status = err?.response?.status;
      if (status === 429) {
        setError('Acceso bloqueado temporalmente (15 min) por múltiples intentos fallidos.');
      } else {
        setError('Acceso denegado. Verifique la clave secreta de desarrollador.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#071510] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#0C221A] border border-emerald-800/60 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-[#0E3F24] to-[#155B34] border-b border-emerald-700/60 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-200" />
            </div>
            <div>
              <h1 className="text-base font-black text-white">
                ProFarm · Monitor de Respaldos (Dev Only)
              </h1>
              <p className="text-xs text-emerald-100/80">
                RF-130 · Acceso blindado con verificación criptográfica y rate-limit anti-fuerza bruta
              </p>
            </div>
          </div>

          {data && (
            <button
              type="button"
              onClick={() => handleConsultar()}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refrescar
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          {/* Formulario de desbloqueo */}
          {!data ? (
            <form onSubmit={handleConsultar} className="space-y-4 max-w-md mx-auto py-6">
              <div className="text-center space-y-1">
                <div className="w-12 h-12 rounded-2xl bg-emerald-900/60 border border-emerald-700/60 flex items-center justify-center mx-auto mb-3">
                  <Lock className="w-6 h-6 text-emerald-300" />
                </div>
                <h2 className="text-sm font-black text-white">Verificación de Desarrollador</h2>
                <p className="text-xs text-slate-400">
                  Máximo 5 intentos por IP cada 15 minutos. La clave no se almacena en el navegador.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-700/60 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Clave Secreta (X-Dev-Access-Key)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    autoComplete="off"
                    value={devKey}
                    onChange={(e) => setDevKey(e.target.value)}
                    placeholder="Ingrese clave secreta..."
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-[#071510] border border-emerald-800/80 text-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider disabled:opacity-50"
              >
                {loading ? 'Verificando...' : 'Desbloquear Monitor de Respaldos'}
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Estado de Neon + Política de respaldo */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-4 rounded-2xl bg-[#071510] border border-emerald-900/70">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Database className="w-3.5 h-3.5 text-emerald-400" /> Base de Datos Neon
                  </span>
                  <p className="text-base font-black text-emerald-300 mt-1">
                    {data.base_datos.connected ? 'CONECTADA' : 'ERROR'}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    {data.base_datos.latencyMs} ms · {data.base_datos.databaseSizePretty ?? 'N/A'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#071510] border border-emerald-900/70">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Cifrado</span>
                  <p className="text-sm font-black text-white mt-1">{data.cifrado}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Retención: {data.retencion_dias} días
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#071510] border border-emerald-900/70">
                  <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" /> Programación
                  </span>
                  <p className="text-xs font-bold text-white mt-1">{data.frecuencia}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Workflow: {data.github_actions.workflow}
                  </p>
                </div>
              </div>

              {/* Últimas ejecuciones de backup */}
              <div className="rounded-2xl bg-[#071510] border border-emerald-900/70 overflow-hidden">
                <div className="px-4 py-3 border-b border-emerald-900/70 flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-emerald-300">
                    Últimos Respaldos Automáticos
                  </h3>
                  <span className="text-[11px] font-mono text-slate-400">
                    GitHub API: {data.github_actions.estado}
                  </span>
                </div>

                {data.github_actions.ultimas_ejecuciones.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    {data.github_actions.estado === 'UNCONFIGURED'
                      ? 'Configure GITHUB_TOKEN en Cloudflare Secrets para visualizar el historial de ejecuciones de GitHub Actions aquí.'
                      : 'No se encontraron ejecuciones recientes.'}
                  </div>
                ) : (
                  <div className="divide-y divide-emerald-950/80">
                    {data.github_actions.ultimas_ejecuciones.map((run) => (
                      <div
                        key={run.id}
                        className="px-4 py-3 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          {run.conclusion === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400" />
                          )}
                          <div>
                            <span className="font-bold text-white">Backup #{run.run_number}</span>
                            <span className="text-[11px] text-slate-400 block font-mono">
                              {new Date(run.created_at).toLocaleString('es-PE')}
                            </span>
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                            run.conclusion === 'success'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {run.conclusion || run.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setData(null);
                    setDevKey('');
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                >
                  Bloquear y Salir
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
