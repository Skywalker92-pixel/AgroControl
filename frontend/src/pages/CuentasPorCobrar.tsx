import React, { useEffect, useState } from 'react';
import {
  Wallet,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  Plus,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { creditosApi } from '../api/services';

interface AbonoItem {
  id: string;
  monto: number;
  metodo_pago: string;
  referencia: string | null;
  observaciones: string | null;
  fecha_pago: string;
  registrado_por: string;
}

interface CreditoItem {
  operacion_id: string;
  fecha_operacion: string;
  cliente_id: string | null;
  cliente_nombre: string;
  cliente_documento: string | null;
  cliente_telefono: string | null;
  vendedor_nombre: string;
  total: number;
  cobrado_inicial: number;
  total_abonado: number;
  saldo_pendiente: number;
  estado_credito: 'PENDIENTE' | 'PARCIAL' | 'PAGADO';
  observaciones: string | null;
  abonos: AbonoItem[];
}

export const CuentasPorCobrar: React.FC = () => {
  const [items, setItems] = useState<CreditoItem[]>([]);
  const [resumen, setResumen] = useState({
    total_creditos: 0,
    monto_total_fiado: 0,
    total_recuperado: 0,
    saldo_por_cobrar: 0,
  });
  const [estadoFiltro, setEstadoFiltro] = useState<'TODOS' | 'PENDIENTE' | 'PARCIAL' | 'PAGADO'>(
    'TODOS',
  );
  const [busqueda, setBusqueda] = useState('');
  const [loading, setLoading] = useState(true);
  const [expandidaId, setExpandidaId] = useState<string | null>(null);

  // Modal de Abono
  const [creditoActivo, setCreditoActivo] = useState<CreditoItem | null>(null);
  const [montoAbono, setMontoAbono] = useState('');
  const [metodoPago, setMetodoPago] = useState<'EFECTIVO' | 'YAPE' | 'PLIN' | 'TRANSFERENCIA'>(
    'EFECTIVO',
  );
  const [referencia, setReferencia] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargarCreditos = async () => {
    setLoading(true);
    try {
      const res = await creditosApi.listar({
        estado: estadoFiltro,
        busqueda: busqueda.trim() || undefined,
      });
      setItems(res.items || []);
      setResumen(
        res.resumen || {
          total_creditos: 0,
          monto_total_fiado: 0,
          total_recuperado: 0,
          saldo_por_cobrar: 0,
        },
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Error al cargar cuentas por cobrar.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    cargarCreditos();
  }, [estadoFiltro]);

  const abrirModalAbono = (item: CreditoItem) => {
    setCreditoActivo(item);
    setMontoAbono(item.saldo_pendiente.toFixed(2));
    setMetodoPago('EFECTIVO');
    setReferencia('');
    setObservaciones('');
  };

  const handleRegistrarAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditoActivo) return;
    const montoNum = Number(montoAbono);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      toast.error('Ingrese un monto válido mayor a 0.');
      return;
    }

    setGuardando(true);
    try {
      const res = await creditosApi.registrarAbono(creditoActivo.operacion_id, {
        monto: montoNum,
        metodo_pago: metodoPago,
        referencia: referencia.trim() || undefined,
        observaciones: observaciones.trim() || undefined,
      });
      toast.success(res.mensaje || 'Abono registrado correctamente.');
      setCreditoActivo(null);
      await cargarCreditos();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'No se pudo registrar el abono.');
    } finally {
      setGuardando(false);
    }
  };

  const badgeEstado = (estado: CreditoItem['estado_credito']) => {
    if (estado === 'PAGADO') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
          <CheckCircle2 className="w-3 h-3" /> PAGADO
        </span>
      );
    }
    if (estado === 'PARCIAL') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
          <Clock className="w-3 h-3" /> PARCIAL
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">
        <AlertCircle className="w-3 h-3" /> PENDIENTE
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-600" />
            Cuentas por Cobrar (Ventas a Crédito)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Control de saldos pendientes de ventas en ruta y registro de abonos auditados (RF-087)
          </p>
        </div>

        <button
          type="button"
          onClick={cargarCreditos}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-2 shadow-sm"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Total Ventas al Crédito
          </span>
          <p className="text-2xl font-black text-slate-900 font-mono mt-1">
            S/ {resumen.monto_total_fiado.toFixed(2)}
          </p>
          <span className="text-[11px] text-slate-500">{resumen.total_creditos} operación(es)</span>
        </div>

        <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-5 shadow-sm">
          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
            Total Recuperado / Abonado
          </span>
          <p className="text-2xl font-black text-emerald-800 font-mono mt-1">
            S/ {resumen.total_recuperado.toFixed(2)}
          </p>
          <span className="text-[11px] text-emerald-700">Pagos recibidos en caja y bancos</span>
        </div>

        <div className="bg-rose-50/70 rounded-2xl border border-rose-200 p-5 shadow-sm">
          <span className="text-[10px] font-black uppercase tracking-wider text-rose-700">
            Saldo Pendiente por Cobrar
          </span>
          <p className="text-2xl font-black text-rose-800 font-mono mt-1">
            S/ {resumen.saldo_por_cobrar.toFixed(2)}
          </p>
          <span className="text-[11px] text-rose-700">Por cobrar a clientes</span>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(['TODOS', 'PENDIENTE', 'PARCIAL', 'PAGADO'] as const).map((est) => (
            <button
              key={est}
              type="button"
              onClick={() => setEstadoFiltro(est)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                estadoFiltro === est
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {est}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            cargarCreditos();
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar cliente, DNI/RUC o vendedor..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
          >
            Buscar
          </button>
        </form>
      </div>

      {/* Tabla */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">Vendedor</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Abonado</th>
                <th className="px-4 py-3 text-right">Saldo</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Cargando cuentas por cobrar...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                    No existen ventas al crédito registradas para este filtro.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const abierto = expandidaId === item.operacion_id;
                  return (
                    <React.Fragment key={item.operacion_id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                          {new Date(item.fecha_operacion).toLocaleDateString('es-PE')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{item.cliente_nombre}</div>
                          {item.cliente_documento && (
                            <div className="text-[11px] text-slate-500 font-mono">
                              {item.cliente_documento}
                              {item.cliente_telefono ? ` · ${item.cliente_telefono}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{item.vendedor_nombre}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-800">
                          S/ {item.total.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">
                          S/ {(item.cobrado_inicial + item.total_abonado).toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-black text-rose-700">
                          S/ {item.saldo_pendiente.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-center">{badgeEstado(item.estado_credito)}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {item.estado_credito !== 'PAGADO' && (
                              <button
                                type="button"
                                onClick={() => abrirModalAbono(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                              >
                                <Plus className="w-3.5 h-3.5" /> Abonar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandidaId(abierto ? null : item.operacion_id)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                              title="Ver historial de abonos"
                            >
                              {abierto ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {abierto && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="px-6 py-3">
                            <div className="text-[11px] font-bold text-slate-600 mb-2">
                              Historial de Abonos ({item.abonos.length})
                            </div>
                            {item.abonos.length === 0 ? (
                              <p className="text-[11px] text-slate-400">
                                Aún no se han registrado abonos para esta deuda.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {item.abonos.map((ab) => (
                                  <div
                                    key={ab.id}
                                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-[11px]"
                                  >
                                    <div className="flex items-center gap-3">
                                      <span className="font-mono text-slate-500">
                                        {new Date(ab.fecha_pago).toLocaleString('es-PE')}
                                      </span>
                                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                                        {ab.metodo_pago}
                                      </span>
                                      {ab.referencia && (
                                        <span className="text-slate-600">Ref: {ab.referencia}</span>
                                      )}
                                      <span className="text-slate-400">
                                        por {ab.registrado_por}
                                      </span>
                                    </div>
                                    <span className="font-mono font-black text-emerald-700">
                                      + S/ {ab.monto.toFixed(2)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Registrar Abono */}
      {creditoActivo && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Registrar Abono de Crédito</h3>
                <p className="text-[11px] text-emerald-100 truncate">
                  {creditoActivo.cliente_nombre} · Saldo: S/ {creditoActivo.saldo_pendiente.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreditoActivo(null)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRegistrarAbono} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Monto a Abonar (S/) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={creditoActivo.saldo_pendiente}
                  required
                  value={montoAbono}
                  onChange={(e) => setMontoAbono(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono font-bold text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Método de Pago *</label>
                <select
                  value={metodoPago}
                  onChange={(e) => setMetodoPago(e.target.value as any)}
                  className="w-full px-3 py-2.5 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="YAPE">Yape</option>
                  <option value="PLIN">Plin</option>
                  <option value="TRANSFERENCIA">Transferencia Bancaria</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nro. Operación / Referencia (opcional)
                </label>
                <input
                  type="text"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  placeholder="Ej. Yape 847392"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Observaciones (opcional)</label>
                <input
                  type="text"
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder="Nota interna del cobro..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreditoActivo(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black disabled:opacity-50"
                >
                  {guardando ? 'Guardando...' : 'Confirmar Abono'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
