import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Truck,
  Package,
  Layers,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShoppingCart,
  Warehouse,
  Calendar,
  RotateCcw,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useMobileStore } from '../../store/mobileStore';
import { AgroAlmacenIcon } from '../../components/movil/AgroIcons';

export const MiCarga: React.FC = () => {
  const navigate = useNavigate();
  const { cargaActiva, clientes, ejecutarPull, registrarDevolucionLocal, isSyncing } =
    useMobileStore();
  const [modalDevolucion, setModalDevolucion] = useState(false);
  const [devProductoId, setDevProductoId] = useState('');
  const [devClienteId, setDevClienteId] = useState('');
  const [devCantidad, setDevCantidad] = useState('1');
  const [devMotivo, setDevMotivo] = useState('');
  const [guardandoDev, setGuardandoDev] = useState(false);

  const handleRegistrarDevolucion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cargaActiva) return;
    const item = cargaActiva.items.find((i) => i.producto_id === devProductoId);
    if (!item) {
      toast.error('Seleccione un producto de su carga.');
      return;
    }
    const cantNum = Number(devCantidad);
    if (!Number.isFinite(cantNum) || cantNum <= 0) {
      toast.error('La cantidad devuelta debe ser mayor a cero.');
      return;
    }
    const cli = clientes.find((c) => c.id === devClienteId);
    setGuardandoDev(true);
    try {
      await registrarDevolucionLocal({
        productoId: item.producto_id,
        productoNombre: item.producto_nombre,
        cantidad: cantNum,
        motivo: devMotivo,
        clienteId: cli?.id,
        clienteNombre: cli?.razon_social,
      });
      toast.success(
        `Devolución registrada (+${cantNum} ${item.unidad_base} a bordo). Encolada para sincronización.`,
      );
      setModalDevolucion(false);
      setDevProductoId('');
      setDevClienteId('');
      setDevCantidad('1');
      setDevMotivo('');
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo registrar la devolución.');
    } finally {
      setGuardandoDev(false);
    }
  };

  const handleRefresh = async () => {
    try {
      await ejecutarPull();
      toast.success('Carga actualizada desde la central.');
    } catch (e: any) {
      toast.error(`No se pudo actualizar desde la central: ${e?.message || 'Sin conexión'}`);
    }
  };

  if (!cargaActiva) {
    return (
      <div className="bg-white border border-[#ECE8DF] rounded-3xl px-6 py-8 shadow-[0_8px_28px_rgba(19,78,46,0.07)] flex flex-col items-center justify-center text-center mt-1 max-w-md mx-auto">
        {/* Ilustración circular cálida de camión en ruta agrícola */}
        <div className="w-32 h-32 rounded-full overflow-hidden shadow-inner border-4 border-[#FBF8F1] mb-5 shrink-0">
          <svg
            viewBox="0 0 128 128"
            className="w-full h-full"
            role="img"
            aria-label="Camión de reparto en ruta agrícola"
          >
            <defs>
              <linearGradient id="agroSky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F59E0B" />
                <stop offset="55%" stopColor="#FCD34D" />
                <stop offset="100%" stopColor="#FEF3C7" />
              </linearGradient>
              <linearGradient id="agroRoad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#EA9A5A" />
                <stop offset="100%" stopColor="#D97736" />
              </linearGradient>
            </defs>
            {/* Cielo atardecer */}
            <rect width="128" height="128" fill="url(#agroSky)" />
            {/* Nubes cálidas */}
            <path d="M12 32c10-6 20-2 28-4 8-2 14-8 24-6 8 2 14 7 22 5 8-2 16-6 26-1v14H12V32z" fill="#FDE68A" opacity="0.55" />
            {/* Colinas verdes */}
            <path d="M0 78 Q32 62 68 74 T128 72 L128 128 L0 128 Z" fill="#84A942" />
            <path d="M0 86 Q44 74 92 84 T128 80 L128 128 L0 128 Z" fill="#658B32" />
            {/* Carretera curva */}
            <path d="M0 94 Q58 88 128 104 L128 128 L0 128 Z" fill="url(#agroRoad)" />
            <path d="M4 106 Q56 101 118 118" fill="none" stroke="#FEF3C7" strokeWidth="2.5" strokeDasharray="8 6" strokeLinecap="round" opacity="0.85" />
            {/* Sombra del camión */}
            <ellipse cx="66" cy="94" rx="34" ry="5" fill="#1F2937" opacity="0.22" />
            {/* Caja de carga del camión */}
            <path d="M24 54 L66 47 L78 52 L78 82 L24 85 Z" fill="#FDE6C4" stroke="#2D372E" strokeWidth="2.4" strokeLinejoin="round" />
            <path d="M66 47 L78 52 L78 82 L66 83 Z" fill="#E8C79B" stroke="#2D372E" strokeWidth="2.2" strokeLinejoin="round" />
            {/* Cabina naranja */}
            <path d="M74 60 L96 60 L104 72 L104 86 L74 86 Z" fill="#F59E0B" stroke="#2D372E" strokeWidth="2.4" strokeLinejoin="round" />
            <path d="M78 63 L94 63 L100 72 L78 72 Z" fill="#FEF3C7" stroke="#2D372E" strokeWidth="2" strokeLinejoin="round" />
            {/* Parrilla y faros */}
            <rect x="85" y="75" width="15" height="6" rx="1.5" fill="#D97706" stroke="#2D372E" strokeWidth="1.5" />
            <circle cx="81" cy="79" r="2.2" fill="#FEF9C3" stroke="#2D372E" strokeWidth="1.2" />
            <circle cx="101" cy="79" r="2.2" fill="#FEF9C3" stroke="#2D372E" strokeWidth="1.2" />
            {/* Ruedas */}
            <circle cx="40" cy="87" r="7.5" fill="#374151" stroke="#1F2937" strokeWidth="2" />
            <circle cx="40" cy="87" r="3" fill="#D1D5DB" />
            <circle cx="76" cy="89" r="8" fill="#374151" stroke="#1F2937" strokeWidth="2" />
            <circle cx="76" cy="89" r="3.2" fill="#D1D5DB" />
            {/* Brotes agrícolas en primer plano */}
            <path d="M26 124 Q24 106 38 98 Q36 112 26 124 Z" fill="#4D7C0F" stroke="#1F2937" strokeWidth="1.5" />
            <path d="M26 124 Q14 112 14 100 Q26 106 26 124 Z" fill="#65A30D" stroke="#1F2937" strokeWidth="1.5" />
            <path d="M100 126 Q98 112 110 106 Q108 118 100 126 Z" fill="#4D7C0F" stroke="#1F2937" strokeWidth="1.5" />
          </svg>
        </div>

        <h2 className="text-[21px] font-black text-[#0F291E] tracking-tight leading-snug">
          Sin Carga Asignada en Ruta
        </h2>
        <p className="text-[13px] text-[#4B5563] mt-2.5 max-w-[270px] leading-relaxed">
          No se ha detectado una carga de distribución activa en estado{' '}
          <strong className="text-[#111827] font-extrabold">EN RUTA</strong> para su usuario.
        </p>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isSyncing}
          className="movil-btn-primary w-full mt-7 min-h-[48px] px-5 py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>Consultar Carga en la Central</span>
        </button>
      </div>
    );
  }

  const totalUnidadesDisponibles = cargaActiva.items.reduce(
    (acc, item) => acc + item.stock_actual_bodega_movil,
    0,
  );
  const totalUnidadesCargadas = cargaActiva.items.reduce(
    (acc, item) => acc + item.cantidad_cargada_total_base,
    0,
  );

  return (
    <div className="space-y-4">
      {/* ========================================================================= */}
      {/* 1. TARJETA RESUMEN DE VEHÍCULO Y RUTA                                      */}
      {/* ========================================================================= */}
      <div className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center font-black">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-black text-white tracking-tight">
                  {cargaActiva.vehiculo.placa}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {cargaActiva.estado}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {cargaActiva.vehiculo.marca} {cargaActiva.vehiculo.modelo}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isSyncing}
            aria-label="Refrescar carga desde la central"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-700/60 hover:bg-slate-700 text-slate-300 active:scale-95 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#38BDF8]"
            title="Refrescar Carga"
          >
            <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="mt-3.5 pt-3 border-t border-slate-700/60 grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1">
              <AgroAlmacenIcon className="w-3.5 h-3.5 text-emerald-400" /> Origen
            </span>
            <p className="text-slate-200 font-semibold truncate mt-0.5">
              {cargaActiva.almacen_origen.nombre}
            </p>
          </div>
          <div>
            <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1">
              <Calendar className="w-3 h-3 text-slate-400" /> Salida
            </span>
            <p className="text-slate-200 font-semibold mt-0.5">
              {new Date(cargaActiva.fecha_salida).toLocaleDateString('es-PE')}
            </p>
          </div>
        </div>
      </div>

      {/* KPI Bento 2.0 + Acceso Directo a Venta (Ley de Fitts) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-800/60 border border-slate-700/60 rounded-2xl p-3.5">
          <span className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
            Inicial Cargado
          </span>
          <p className="text-2xl font-black text-slate-200 mt-1 font-mono tabular-nums">
            {totalUnidadesCargadas.toLocaleString('es-PE')}
          </p>
          <span className="text-[11px] text-slate-400 mt-1 block">
            {cargaActiva.items.length} producto(s)
          </span>
        </div>
        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-2xl p-3.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] uppercase tracking-wider font-bold text-emerald-400">
              A Bordo
            </span>
            {totalUnidadesCargadas > 0 && (
              <span className="text-[11px] font-black font-mono text-[#38BDF8] tabular-nums">
                {Math.round((totalUnidadesDisponibles / totalUnidadesCargadas) * 100)}%
              </span>
            )}
          </div>
          <p className="text-2xl font-black text-emerald-400 mt-1 font-mono tabular-nums">
            {totalUnidadesDisponibles.toLocaleString('es-PE')}
          </p>
          {totalUnidadesCargadas > 0 && (
            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#059669] to-[#34D399] transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(0, Math.round((totalUnidadesDisponibles / totalUnidadesCargadas) * 100)))}%`,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* CTA Rápido de Venta + Devolución en Ruta Offline (RF-105) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => navigate('/movil/venta')}
          className="w-full min-h-[48px] py-3 px-4 rounded-2xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          <ShoppingCart className="w-5 h-5" />
          <span>Registrar Nueva Venta Ahora</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (cargaActiva.items.length > 0 && !devProductoId) {
              setDevProductoId(cargaActiva.items[0].producto_id);
            }
            setModalDevolucion(true);
          }}
          className="w-full min-h-[44px] py-2.5 px-4 rounded-2xl bg-white border border-[#DCD6C9] text-[#0F291E] font-bold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-transform shadow-sm"
        >
          <RotateCcw className="w-4 h-4 text-[#1B7A43]" />
          <span>Registrar Devolución de Cliente (Offline)</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 2. LISTADO DETALLADO DE MERCADERÍA DISPONIBLE                              */}
      {/* ========================================================================= */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">
            Productos en Bodega Móvil ({cargaActiva.items.length})
          </h3>
          <span className="text-[11px] text-emerald-400 font-semibold">
            Actualización local en vivo
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {cargaActiva.items.map((item) => {
          const factor = item.presentacion_factor || 1;
          const cajasDisponibles = Math.floor(item.stock_actual_bodega_movil / factor);
          const sueltasDisponibles = Number(
            (item.stock_actual_bodega_movil % factor).toFixed(3),
          );

          const porcentajeRestante =
            item.cantidad_cargada_total_base > 0
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    (item.stock_actual_bodega_movil / item.cantidad_cargada_total_base) * 100,
                  ),
                )
              : 0;

          return (
            <div
              key={item.producto_id}
              className="bg-slate-800/80 border border-slate-700/70 rounded-2xl p-3.5 space-y-2.5 transition-all"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-mono font-bold text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700">
                    {item.producto_codigo}
                  </span>
                  <h4 className="font-extrabold text-sm text-white mt-1 leading-snug">
                    {item.producto_nombre}
                  </h4>
                  {item.presentacion_nombre && (
                    <span className="inline-block text-[11px] font-semibold text-emerald-300 bg-emerald-950/60 border border-emerald-800/40 px-2 py-0.5 rounded-full mt-1">
                      {item.presentacion_nombre} (Factor: {factor})
                    </span>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div className="text-xs text-slate-400 font-medium">Disponible</div>
                  <div className="text-lg font-black text-emerald-400 font-mono">
                    {item.stock_actual_bodega_movil}{' '}
                    <span className="text-xs text-slate-400 font-sans">{item.unidad_base}</span>
                  </div>
                </div>
              </div>

              {/* Barra de progreso de consumo de stock */}
              <div className="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    porcentajeRestante > 50
                      ? 'bg-emerald-500'
                      : porcentajeRestante > 20
                      ? 'bg-amber-500'
                      : 'bg-rose-500'
                  }`}
                  style={{ width: `${porcentajeRestante}%` }}
                />
              </div>

              {/* Desglose de empaques */}
              <div className="flex items-center justify-between text-[11px] text-slate-400 bg-slate-900/60 px-3 py-1.5 rounded-xl border border-slate-800">
                <span>
                  Inicial:{' '}
                  <strong className="text-slate-300 font-mono">
                    {item.cantidad_cargada_total_base} {item.unidad_base}
                  </strong>
                </span>
                {item.presentacion_factor > 1 && (
                  <span>
                    Equiv:{' '}
                    <strong className="text-emerald-400 font-mono">
                      {cajasDisponibles} cajas + {sueltasDisponibles} {item.unidad_base}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {/* Botón flotante para Vender */}
      <div className="pt-2">
        <button
          onClick={() => navigate('/movil/venta')}
          className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-black py-4 rounded-2xl text-base shadow-xl shadow-emerald-950 flex items-center justify-center gap-2 active:scale-98 transition-all"
        >
          <ShoppingCart className="w-5 h-5" />
          <span>Registrar Venta o Entrega en Ruta</span>
        </button>
      </div>

      {/* Modal Bottom Sheet: Devolución de Producto en Ruta (RF-105 Offline) */}
      {modalDevolucion && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 movil-backdrop-enter"
          onClick={() => setModalDevolucion(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white border border-[#ECE8DF] text-[#0F291E] shadow-2xl overflow-hidden movil-sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-[#0E3F24] to-[#1D7544]">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 !text-white" />
                <div>
                  <h3 className="text-sm font-black !text-white">Devolución en Ruta (Offline)</h3>
                  <p className="text-[11px] text-[#CBE6D6]">
                    Reingresa stock a tu bodega móvil y sincroniza con central
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalDevolucion(false)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/15"
              >
                <X className="w-5 h-5 !text-white" />
              </button>
            </div>

            <form onSubmit={handleRegistrarDevolucion} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#0F291E] mb-1">Producto devuelto *</label>
                <select
                  required
                  value={devProductoId}
                  onChange={(e) => setDevProductoId(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[#F4F1EA] border border-[#DCD6C9] font-semibold"
                >
                  <option value="">Seleccione producto...</option>
                  {cargaActiva.items.map((it) => (
                    <option key={it.producto_id} value={it.producto_id}>
                      {it.producto_nombre} (A bordo: {it.stock_actual_bodega_movil} {it.unidad_base})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#0F291E] mb-1">Cliente (opcional)</label>
                <select
                  value={devClienteId}
                  onChange={(e) => setDevClienteId(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[#F4F1EA] border border-[#DCD6C9] font-semibold"
                >
                  <option value="">Sin especificar</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.razon_social}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-[#0F291E] mb-1">
                  Cantidad devuelta (unidades base) *
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  value={devCantidad}
                  onChange={(e) => setDevCantidad(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[#F4F1EA] border border-[#DCD6C9] font-mono font-bold text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0F291E] mb-1">
                  Motivo de la devolución *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={devMotivo}
                  onChange={(e) => setDevMotivo(e.target.value)}
                  placeholder="Ej. Cliente rechazó por cambio de pedido"
                  className="w-full p-2.5 rounded-xl bg-[#F4F1EA] border border-[#DCD6C9] font-medium"
                />
              </div>

              <div className="pt-2 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalDevolucion(false)}
                  className="min-h-[44px] rounded-xl bg-[#F4F1EA] border border-[#DCD6C9] font-bold text-[#0F291E]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoDev}
                  className="movil-btn-primary min-h-[44px] rounded-xl font-black disabled:opacity-50"
                >
                  {guardandoDev ? 'Guardando...' : 'Guardar Devolución'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
