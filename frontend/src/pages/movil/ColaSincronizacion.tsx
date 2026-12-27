import React, { useState } from 'react';
import {
  RefreshCw,
  Send,
  DownloadCloud,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Smartphone,
  Trash2,
  Wifi,
  WifiOff,
  ChevronDown,
  ChevronUp,
  UserPlus,
  RotateCw,
  Printer,
  MessageCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useMobileStore } from '../../store/mobileStore';
import { OperacionSyncLocal } from '../../types';
import {
  buildTicketVentaText,
  loadPrinterConfig,
  printThermalText,
} from '../../lib/thermalPrinter';

export const ColaSincronizacion: React.FC = () => {
  const {
    codigoDispositivo,
    dispositivoId,
    dispositivo,
    ultimaSincronizacion,
    colaOperaciones,
    cargaActiva,
    clientes,
    isOnline,
    isSyncing,
    syncError,
    ejecutarPull,
    ejecutarPush,
    sincronizarTodo,
    limpiarHistorialSincronizado,
    reintentarOperacionFallida,
  } = useMobileStore();

  const [filtroEstado, setFiltroEstado] = useState<
    'TODAS' | 'PENDIENTE' | 'SINCRONIZADA' | 'OBSERVADA' | 'ERROR'
  >('TODAS');
  const [expandidaId, setExpandidaId] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);
  const [imprimiendoOpId, setImprimiendoOpId] = useState<string | null>(null);

  const handleReimprimirTicket = async (op: OperacionSyncLocal) => {
    setImprimiendoOpId(op.id);
    try {
      const cfg = await loadPrinterConfig();
      const cli = clientes.find((c) => c.id === op.cliente_id);
      const text = buildTicketVentaText(
        {
          codigoOperacion: op.id,
          fechaIso: op.fecha_operacion,
          vendedorNombre: cargaActiva?.chofer?.nombre || 'Vendedor en Ruta',
          vehiculoPlaca: cargaActiva?.vehiculo?.placa,
          clienteNombre: op.cliente_nombre || cli?.razon_social || 'Cliente',
          clienteDocumento: cli?.numero_documento,
          metodoPago: op.metodo_pago || 'EFECTIVO',
          items: (op.detalles || []).map((d) => ({
            nombre: d.producto_nombre || 'Producto',
            cantidadTexto: `${d.cantidad} un`,
            precioUnitario: d.precio_unitario,
            subtotal: d.subtotal,
          })),
          total: op.total,
          montoCobrado: op.monto_cobrado ?? 0,
          observaciones: op.observaciones,
        },
        cfg.paperWidthMm,
      );
      const res = await printThermalText(text, cfg);
      toast.success(
        res.mode === 'bluetooth'
          ? `Ticket reimpreso (${res.paperWidthMm}mm) por Bluetooth.`
          : `Vista previa de reimpresión (${res.paperWidthMm}mm) abierta.`,
      );
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo reimprimir el ticket.');
    } finally {
      setImprimiendoOpId(null);
    }
  };

  const handleReenviarWhatsApp = (op: OperacionSyncLocal) => {
    const fechaFormateada = new Date(op.fecha_operacion).toLocaleString('es-PE', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
    const lineasDetalle = (op.detalles || [])
      .map(
        (d) =>
          `• ${d.cantidad} x ${d.producto_nombre} (S/ ${d.precio_unitario.toFixed(2)}) = S/ ${d.subtotal.toFixed(2)}`,
      )
      .join('\n');

    const texto = [
      '*AGROINVERSIONES MENDOZA E.I.R.L. — NOTA DE VENTA*',
      `Fecha: ${fechaFormateada}`,
      `Ticket: NV01-${op.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
      `Cliente: ${op.cliente_nombre || 'Cliente'}`,
      `Pago: ${op.metodo_pago || 'EFECTIVO'}`,
      '--------------------------------',
      lineasDetalle,
      '--------------------------------',
      `*TOTAL: S/ ${op.total.toFixed(2)}*`,
      `Cobrado: S/ ${(op.monto_cobrado || 0).toFixed(2)}`,
      ...(op.observaciones ? [`Obs: ${op.observaciones}`] : []),
      'Documento de control interno — ¡Gracias por su compra!',
    ].join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener,noreferrer');
  };

  const pendientes = colaOperaciones.filter((op) => op.estado_local === 'PENDIENTE');
  const fallidas = colaOperaciones.filter((op) => op.estado_local === 'ERROR');
  const sincronizadas = colaOperaciones.filter((op) => op.estado_local === 'SINCRONIZADA');
  const observadas = colaOperaciones.filter((op) => op.estado_local === 'OBSERVADA');

  const handleReintentarFallida = async (operacionId?: string) => {
    setMensajeExito(null);
    try {
      await reintentarOperacionFallida(operacionId);
      setMensajeExito('Reintento de sincronización completado.');
    } catch {
      // Error manejado por syncError en el store
    }
  };

  const operacionesFiltradas = colaOperaciones.filter((op) => {
    if (filtroEstado === 'TODAS') return true;
    return op.estado_local === filtroEstado;
  });

  const handlePush = async () => {
    setMensajeExito(null);
    try {
      const res = await ejecutarPush();
      setMensajeExito(
        `Lote enviado: ${res.enviadas} transacciones enviadas (${res.aplicadas} aplicadas en central, ${res.observadas} observadas).`,
      );
    } catch (e: any) {
      // Error handled by store syncError
    }
  };

  const handlePull = async (completo = false) => {
    setMensajeExito(null);
    try {
      await ejecutarPull(completo);
      setMensajeExito('Catálogo maestro y carga descargados exitosamente.');
    } catch (e: any) {
      // Error handled by store
    }
  };

  const handleSincronizarTodo = async () => {
    setMensajeExito(null);
    try {
      await sincronizarTodo();
      setMensajeExito('Sincronización bidireccional (Push + Pull) finalizada con éxito.');
    } catch (e: any) {
      // Error handled by store
    }
  };

  return (
    <div className="space-y-4 pb-16">
      {/* ========================================================================= */}
      {/* 1. ESTADO DEL TERMINAL Y CONECTIVIDAD                                      */}
      {/* ========================================================================= */}
      <div className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-black text-white">{codigoDispositivo}</h2>
              <p className="text-[11px] text-slate-400 font-mono">
                {dispositivoId ? `ID: ${dispositivoId.substring(0, 18)}...` : 'No registrado en central'}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-[11px] font-bold">
            {isOnline ? (
              <span className="inline-flex items-center gap-1 text-emerald-300 border border-emerald-500/30 bg-emerald-950/60 px-2.5 py-1 rounded-full">
                <Wifi className="w-3 h-3 text-emerald-400" /> Conectado
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-rose-300 border border-rose-500/30 bg-rose-950/60 px-2.5 py-1 rounded-full">
                <WifiOff className="w-3 h-3 text-rose-400" /> Sin Conexión
              </span>
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-700/60 flex items-center justify-between text-[11px] text-slate-400">
          <span>Última sincronización:</span>
          <span className="font-semibold text-slate-200">
            {ultimaSincronizacion
              ? new Date(ultimaSincronizacion).toLocaleTimeString('es-PE', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })
              : 'Nunca'}
          </span>
        </div>
      </div>

      {/* Alertas */}
      {syncError && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-center justify-between gap-2 text-rose-300 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{syncError}</span>
          </div>
          {isOnline && (pendientes.length > 0 || fallidas.length > 0) && (
            <button
              onClick={() => handleReintentarFallida()}
              disabled={isSyncing}
              className="shrink-0 px-2.5 py-1 bg-rose-600/80 hover:bg-rose-500 text-white rounded-lg text-[11px] font-black flex items-center gap-1"
            >
              <RotateCw className="w-3 h-3" />
              Reintentar
            </button>
          )}
        </div>
      )}

      {mensajeExito && (
        <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center gap-2 text-emerald-300 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{mensajeExito}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. BOTONES DE ACCIÓN DE SINCRONIZACIÓN                                     */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => handlePull(false)}
          disabled={isSyncing || !isOnline}
          className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 p-3 rounded-xl text-left space-y-1 active:scale-95 transition-all"
        >
          <div className="flex items-center justify-between text-cyan-400">
            <DownloadCloud className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span className="text-[11px] font-bold uppercase tracking-wider">PULL</span>
          </div>
          <p className="text-xs font-black text-white">Descargar Catálogo</p>
          <span className="text-[11px] text-slate-400 block">Precios, clientes, carga</span>
        </button>

        <button
          onClick={fallidas.length > 0 ? () => handleReintentarFallida() : handlePush}
          disabled={isSyncing || !isOnline || (pendientes.length === 0 && fallidas.length === 0)}
          className="bg-emerald-950/60 hover:bg-emerald-900/60 disabled:opacity-40 border border-emerald-800/80 p-3 rounded-xl text-left space-y-1 active:scale-95 transition-all"
        >
          <div className="flex items-center justify-between text-emerald-400">
            <Send className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span className="text-[11px] font-black uppercase tracking-wider">
              {pendientes.length + fallidas.length} PUSH
            </span>
          </div>
          <p className="text-xs font-black text-white">
            {fallidas.length > 0 ? 'Reintentar Envíos' : 'Enviar Pendientes'}
          </p>
          <span className="text-[11px] text-emerald-300 block">Subir cola a central</span>
        </button>
      </div>

      <button
        onClick={handleSincronizarTodo}
        disabled={isSyncing || !isOnline}
        className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-emerald-950 active:scale-95 transition-all"
      >
        <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
        <span>{isSyncing ? 'Procesando Transacciones...' : 'Sincronizar Todo Ahora (Push + Pull)'}</span>
      </button>

      {/* ========================================================================= */}
      {/* 3. MONITOR DE COLA LOCAL DE OPERACIONES                                    */}
      {/* ========================================================================= */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">
            Transacciones Locales ({colaOperaciones.length})
          </h3>

          {sincronizadas.length > 0 && (
            <button
              onClick={limpiarHistorialSincronizado}
              className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1 font-semibold"
            >
              <Trash2 className="w-3 h-3" />
              <span>Limpiar completadas</span>
            </button>
          )}
        </div>

        {/* Pestañas de Filtro */}
        <div className="flex gap-1 bg-slate-900/80 p-1 rounded-xl border border-slate-800 text-[11px]">
          <button
            onClick={() => setFiltroEstado('TODAS')}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              filtroEstado === 'TODAS'
                ? 'bg-slate-700 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Todas ({colaOperaciones.length})
          </button>
          <button
            onClick={() => setFiltroEstado('PENDIENTE')}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              filtroEstado === 'PENDIENTE'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Pend ({pendientes.length})
          </button>
          <button
            onClick={() => setFiltroEstado('SINCRONIZADA')}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              filtroEstado === 'SINCRONIZADA'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Sync ({sincronizadas.length})
          </button>
          <button
            onClick={() => setFiltroEstado('OBSERVADA')}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              filtroEstado === 'OBSERVADA'
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Obs ({observadas.length})
          </button>
          {fallidas.length > 0 && (
            <button
              onClick={() => setFiltroEstado('ERROR')}
              className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
                filtroEstado === 'ERROR'
                  ? 'bg-rose-600/30 text-rose-200 border border-rose-500/50 shadow'
                  : 'text-rose-400 hover:text-rose-200'
              }`}
            >
              Err ({fallidas.length})
            </button>
          )}
        </div>

        {/* Lista de Operaciones (1 columna en celular, 2 columnas en tablet) */}
        {operacionesFiltradas.length === 0 ? (
          <div className="text-center py-8 bg-slate-800/40 rounded-2xl border border-slate-800 p-4">
            <CheckCircle2 className="w-8 h-8 text-slate-600 mx-auto mb-2" />
            <p className="text-xs text-slate-400">
              No hay transacciones en este estado.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {operacionesFiltradas.map((op) => {
            const isExpanded = expandidaId === op.id;
            const esClienteNuevo = op.tipo_operacion === 'CLIENTE_NUEVO';
            const datosCli = (op as any).payload || (op as any).datos || {};
            const tituloOperacion = esClienteNuevo
              ? datosCli.razon_social || op.cliente_nombre || 'Nuevo Cliente en Ruta'
              : op.cliente_nombre || 'Venta en Ruta';

            return (
              <div
                key={op.id}
                className="bg-slate-800/90 border border-slate-700/80 rounded-2xl p-3.5 space-y-2 shadow-md"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {op.estado_local === 'PENDIENTE' && (
                      <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        <Clock className="w-3 h-3" /> PENDIENTE
                      </span>
                    )}
                    {op.estado_local === 'SINCRONIZADA' && (
                      <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        <CheckCircle2 className="w-3 h-3" /> APLICADA
                      </span>
                    )}
                    {op.estado_local === 'OBSERVADA' && (
                      <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        <AlertTriangle className="w-3 h-3" /> OBSERVADA
                      </span>
                    )}
                    {op.estado_local === 'ERROR' && (
                      <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-600/30 text-rose-200 border border-rose-500/50">
                        <AlertTriangle className="w-3 h-3" /> FALLIDA
                      </span>
                    )}
                    {esClienteNuevo && (
                      <span className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                        <UserPlus className="w-3 h-3" /> CLIENTE NUEVO
                      </span>
                    )}
                    <span className="text-[11px] text-slate-400 font-mono">
                      {new Date(op.fecha_operacion).toLocaleTimeString('es-PE', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {!esClienteNuevo && (
                    <span className="text-xs font-black text-emerald-400">
                      S/ {op.total.toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="min-w-0 pr-2">
                    <h4 className="font-extrabold text-xs text-white truncate">
                      {tituloOperacion}
                    </h4>
                    {esClienteNuevo ? (
                      <span className="text-[11px] text-slate-400 font-mono">
                        {datosCli.tipo_documento || 'DOC'}: {datosCli.numero_documento || '-'}
                        {datosCli.direccion ? ` • ${datosCli.direccion}` : ''}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        Pago: <strong className="text-slate-300">{op.metodo_pago || 'EFECTIVO'}</strong> • {(op.detalles || []).length} ítems
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {op.tipo_operacion === 'VENTA' && (
                      <button
                        type="button"
                        onClick={() => handleReimprimirTicket(op)}
                        disabled={imprimiendoOpId === op.id}
                        className="p-1.5 rounded-lg bg-[#E6F4EC] text-[#134E2E] border border-[#BBE3CB] active:scale-95 transition-transform disabled:opacity-50"
                        title="Reimprimir Ticket Térmico"
                        aria-label="Reimprimir ticket de esta venta"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    )}

                    {(op.estado_local === 'ERROR' || (op.estado_local === 'PENDIENTE' && Boolean(syncError))) && isOnline && (
                      <button
                        onClick={() => handleReintentarFallida(op.id)}
                        disabled={isSyncing}
                        className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                        title="Reintentar envío de esta operación"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>Reintentar</span>
                      </button>
                    )}

                    <button
                      onClick={() => setExpandidaId(isExpanded ? null : op.id)}
                      className="p-1 rounded-lg bg-slate-700/60 text-slate-300"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Motivo de Observación o Error si falló en servidor */}
                {(op.estado_local === 'OBSERVADA' || op.estado_local === 'ERROR') && op.motivo_observacion && (
                  <div className="p-2 bg-rose-950/50 border border-rose-800/60 rounded-xl text-[11px] text-rose-300">
                    <strong>Motivo:</strong> {op.motivo_observacion}
                  </div>
                )}

                {/* Detalle Desplegable */}
                {isExpanded && (
                  <div className="pt-2 border-t border-slate-700/60 space-y-1.5 text-[11px] bg-slate-900/60 p-2.5 rounded-xl">
                    <p className="text-[11px] text-slate-400 font-mono truncate">
                      UUID: {op.id}
                    </p>
                    {esClienteNuevo ? (
                      <div className="space-y-1 pt-1 text-slate-300">
                        <p>
                          <span className="text-slate-400">Documento:</span>{' '}
                          {datosCli.tipo_documento || 'DNI'} {datosCli.numero_documento || '-'}
                        </p>
                        {datosCli.telefono && (
                          <p>
                            <span className="text-slate-400">Teléfono:</span> {datosCli.telefono}
                          </p>
                        )}
                        {datosCli.direccion && (
                          <p>
                            <span className="text-slate-400">Dirección:</span> {datosCli.direccion}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1 pt-1">
                        {(op.detalles || []).map((d, i) => (
                          <div key={i} className="flex justify-between text-slate-300">
                            <span className="truncate pr-2">
                              {d.cantidad} un x {d.producto_nombre}
                            </span>
                            <span className="font-bold shrink-0">
                              S/ {d.subtotal.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {op.observaciones && (
                      <p className="text-[11px] text-slate-400 pt-1 italic">
                        Obs: "{op.observaciones}"
                      </p>
                    )}
                    {op.tipo_operacion === 'VENTA' && (
                      <div className="pt-2 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleReimprimirTicket(op)}
                          disabled={imprimiendoOpId === op.id}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-600 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            {imprimiendoOpId === op.id ? 'Imprimiendo...' : 'Reimprimir Ticket'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReenviarWhatsApp(op)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#25D366] text-slate-950 font-black text-[11px] flex items-center justify-center gap-1.5 active:scale-95"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        )}
      </div>
    </div>
  );
};
