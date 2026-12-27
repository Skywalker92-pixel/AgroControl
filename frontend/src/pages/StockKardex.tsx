import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Layers,
  AlertCircle,
  ShieldCheck,
  Download,
} from 'lucide-react';
import { toast } from 'sonner';
import { useWarehouseStore } from '../store/warehouseStore';
import { stockApi, kardexApi, catalogoApi, usuariosApi, reportesApi } from '../api/services';
import { isRequestCanceled, normalizeHttpError } from '../lib/httpError';
import { StockItem, MovimientoKardex, Producto, Usuario } from '../types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchInput,
  Skeleton,
  Tooltip,
} from '../components/ui';

export const StockKardex: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { almacenActivo } = useWarehouseStore();
  const initialTab = searchParams.get('tab') === 'kardex' ? 'kardex' : 'saldos';
  const initialEstado = searchParams.get('estado') || 'TODOS';
  const initialProd = searchParams.get('producto') || '';

  const [tabActiva, setTabActiva] = useState<'saldos' | 'kardex'>(initialTab);
  const [filtroEstadoStock, setFiltroEstadoStock] = useState<string>(initialEstado);

  // Estados de Saldos
  const [saldos, setSaldos] = useState<StockItem[]>([]);
  const [filtroProducto, setFiltroProducto] = useState('');
  const [isLoadingSaldos, setIsLoadingSaldos] = useState(true);

  // Estados de Kárdex
  const [movimientos, setMovimientos] = useState<MovimientoKardex[]>([]);
  const [resumenPeriodo, setResumenPeriodo] = useState<{
    saldo_inicial?: number;
    saldo_final?: number;
  }>({});
  const [productos, setProductos] = useState<Producto[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [kardexProductoId, setKardexProductoId] = useState(initialProd);
  const [kardexTipo, setKardexTipo] = useState('');
  const [kardexUsuarioId, setKardexUsuarioId] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [isLoadingKardex, setIsLoadingKardex] = useState(false);
  const [errorSaldos, setErrorSaldos] = useState<string | null>(null);
  const [errorKardex, setErrorKardex] = useState<string | null>(null);

  // Conciliación real en vivo desde el backend (nunca valores simulados/quemados)
  const [conciliacion, setConciliacion] = useState<{
    total_kardex: number;
    saldo_fisico: number;
    discrepancia: number;
    conciliado: boolean;
  } | null>(null);
  const [errorConciliacion, setErrorConciliacion] = useState<string | null>(null);

  const cargarSaldos = async (signal?: AbortSignal) => {
    setIsLoadingSaldos(true);
    setErrorSaldos(null);
    try {
      const data = await stockApi.consultar(almacenActivo?.id, undefined, signal);
      setSaldos(data);
    } catch (err) {
      if (isRequestCanceled(err)) return;
      setErrorSaldos(normalizeHttpError(err, { fallbackMessage: 'No se pudo consultar los saldos.' }).message);
    } finally {
      setIsLoadingSaldos(false);
    }
  };

  const cargarKardex = async (signal?: AbortSignal) => {
    setIsLoadingKardex(true);
    setErrorKardex(null);
    setErrorConciliacion(null);
    setConciliacion(null);
    try {
      const res = await kardexApi.consultar(
        {
          producto_id: kardexProductoId || undefined,
          ubicacion_id: almacenActivo?.id || undefined,
          usuario_id: kardexUsuarioId || undefined,
          tipo: kardexTipo || undefined,
          fecha_desde: fechaDesde || undefined,
          fecha_hasta: fechaHasta || undefined,
          limit: 50,
        },
        signal,
      );
      setMovimientos(res.items || []);
      setResumenPeriodo({
        saldo_inicial:
          res.saldo_inicial_periodo !== undefined ? Number(res.saldo_inicial_periodo) : undefined,
        saldo_final:
          res.saldo_final_periodo !== undefined ? Number(res.saldo_final_periodo) : undefined,
      });

      if (kardexProductoId && almacenActivo?.id) {
        try {
          const conc = await kardexApi.conciliar(kardexProductoId, almacenActivo.id, signal);
          if (
            conc &&
            conc.total_kardex !== undefined &&
            conc.saldo_fisico !== undefined &&
            conc.discrepancia !== undefined
          ) {
            const discrepanciaNum = Number(conc.discrepancia);
            setConciliacion({
              total_kardex: Number(conc.total_kardex),
              saldo_fisico: Number(conc.saldo_fisico),
              discrepancia: discrepanciaNum,
              conciliado:
                conc.conciliado !== undefined
                  ? Boolean(conc.conciliado)
                  : Math.abs(discrepanciaNum) < 0.0005,
            });
          } else {
            setErrorConciliacion('La respuesta de conciliación llegó incompleta.');
          }
        } catch (concErr) {
          if (isRequestCanceled(concErr)) return;
          setErrorConciliacion(
            normalizeHttpError(concErr, { fallbackMessage: 'No se pudo verificar la conciliación.' }).message,
          );
        }
      }
    } catch (err) {
      if (isRequestCanceled(err)) return;
      setErrorKardex(normalizeHttpError(err, { fallbackMessage: 'No se pudo cargar el libro de Kárdex.' }).message);
    } finally {
      setIsLoadingKardex(false);
    }
  };

  useEffect(() => {
    catalogoApi.listarProductos().then(setProductos).catch(console.error);
    usuariosApi.listarTrabajadoresActivos().then(setUsuarios).catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (tabActiva === 'saldos') {
      cargarSaldos(controller.signal);
    } else {
      cargarKardex(controller.signal);
    }
    return () => controller.abort();
  }, [tabActiva, almacenActivo?.id, kardexProductoId, kardexTipo, kardexUsuarioId, fechaDesde, fechaHasta]);

  const handleExportarKardexCsv = async () => {
    setIsExportingCsv(true);
    try {
      await reportesApi.descargarCsv(
        'movimientos-kardex',
        {
          ubicacion_id: almacenActivo?.id || undefined,
          producto_id: kardexProductoId || undefined,
          usuario_id: kardexUsuarioId || undefined,
          tipo: kardexTipo || undefined,
          fecha_desde: fechaDesde || undefined,
          fecha_hasta: fechaHasta || undefined,
        },
        `kardex_${almacenActivo?.codigo || 'general'}.csv`,
      );
      toast.success('Kárdex exportado en formato CSV.');
    } catch (err) {
      toast.error(
        normalizeHttpError(err, { fallbackMessage: 'No se pudo exportar el Kárdex a CSV.' })
          .message,
      );
    } finally {
      setIsExportingCsv(false);
    }
  };

  const minimosPorProducto = useMemo(() => {
    const map = new Map<string, number>();
    productos.forEach((p) => {
      if (p.stock_minimo !== undefined && p.stock_minimo !== null) {
        map.set(p.id, Number(p.stock_minimo));
      }
    });
    return map;
  }, [productos]);

  const obtenerEstadoStock = (item: StockItem): 'agotado' | 'stock_bajo' | 'disponible' => {
    const disp = Number(item.cantidad_disponible);
    if (disp <= 0) return 'agotado';
    const minimo = minimosPorProducto.get(item.producto.id);
    if (minimo !== undefined && minimo > 0 && disp <= minimo) return 'stock_bajo';
    return 'disponible';
  };

  const saldosFiltrados = saldos.filter((s) => {
    const matchText =
      s.producto.nombre.toLowerCase().includes(filtroProducto.toLowerCase()) ||
      s.producto.codigo_interno.toLowerCase().includes(filtroProducto.toLowerCase());
    if (!matchText) return false;
    if (filtroEstadoStock === 'agotado') return obtenerEstadoStock(s) === 'agotado';
    if (filtroEstadoStock === 'bajo') return obtenerEstadoStock(s) === 'stock_bajo';
    return true;
  });

  const formatearFecha = (fechaStr: string) => {
    try {
      const d = new Date(fechaStr);
      return d.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return fechaStr;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Control de Stock & Kárdex"
        description="Consulta el triple saldo en tiempo real, movimientos históricos y conciliación matemática"
        icon={<Layers className="w-6 h-6" />}
        breadcrumbs={[{ label: 'Stock & Kárdex' }]}
        actions={
          <div className="flex bg-[#E2E8F0] p-1 rounded-btn text-xs font-bold">
            <button
              type="button"
              onClick={() => setTabActiva('saldos')}
              className={`px-4 py-1.5 rounded-md transition-all ${
                tabActiva === 'saldos'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Matriz de Triple Saldo
            </button>
            <button
              type="button"
              onClick={() => setTabActiva('kardex')}
              className={`px-4 py-1.5 rounded-md transition-all inline-flex items-center gap-1.5 ${
                tabActiva === 'kardex'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>Libro de Kárdex</span>
              <Tooltip
                label="¿Qué es Kárdex?"
                content="Historial de movimientos y saldos de un producto"
              />
            </button>
          </div>
        }
      />

      {/* PESTAÑA 1: SALDOS */}
      {tabActiva === 'saldos' && (
        <div className="space-y-4">
          <div className="bg-white p-3.5 rounded-card border border-[#E2E8F0] shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <SearchInput
              value={filtroProducto}
              onChange={setFiltroProducto}
              placeholder="Buscar existencias por producto o código..."
              ariaLabel="Buscar existencias en stock"
              className="flex-1"
            />
            <select
              aria-label="Filtrar por estado de stock"
              value={filtroEstadoStock}
              onChange={(e) => setFiltroEstadoStock(e.target.value)}
              className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-[#CBD5E1] rounded-field bg-white text-[#0F172A]"
            >
              <option value="TODOS">Todos los estados</option>
              <option value="bajo">Stock bajo</option>
              <option value="agotado">Agotados</option>
            </select>
          </div>

          {errorSaldos && (
            <ErrorState message={errorSaldos} onRetry={() => cargarSaldos()} />
          )}

          <div className="bg-white rounded-card border border-[#E2E8F0] shadow-sm overflow-hidden">
            <div className="px-4 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium text-[#64748B] sm:hidden">
              Deslice horizontalmente para ver todas las columnas →
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F1F5F9] text-[#475569] font-bold uppercase tracking-wider text-[10px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 sticky left-0 bg-[#F1F5F9] z-10">Código</th>
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Almacén</th>
                    <th className="px-4 py-3 text-right text-[#1E3A8A] bg-[#DBEAFE]/40">
                      <span className="inline-flex items-center justify-end gap-1">
                        Stock Físico
                        <Tooltip
                          label="¿Qué es Stock Físico?"
                          content="Cantidad total de productos existentes en el almacén"
                        />
                      </span>
                    </th>
                    <th className="px-4 py-3 text-right text-[#A16207] bg-[#FEF3C7]/40">
                      <span className="inline-flex items-center justify-end gap-1">
                        Stock Reservado
                        <Tooltip
                          label="¿Qué es Stock Reservado?"
                          content="Productos comprometidos en pedidos pendientes"
                        />
                      </span>
                    </th>
                    <th className="px-4 py-3 text-right text-[#15803D] bg-[#DCFCE7]/40">
                      <span className="inline-flex items-center justify-end gap-1">
                        Stock Disponible
                        <Tooltip
                          label="¿Qué es Stock Disponible?"
                          content="Cantidad que todavía puede utilizarse o venderse"
                        />
                      </span>
                    </th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-[#0F172A]">
                  {isLoadingSaldos ? (
                    <tr>
                      <td colSpan={8} className="p-5">
                        <Skeleton rows={4} className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : saldosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-4">
                        <EmptyState
                          title="No hay existencias registradas para los criterios seleccionados"
                          description="Prueba cambiar el filtro de estado o seleccionar otro almacén."
                        />
                      </td>
                    </tr>
                  ) : (
                    saldosFiltrados.map((item, idx) => {
                      const estadoStock = obtenerEstadoStock(item);
                      return (
                      <tr key={idx} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-mono font-bold text-[#0F172A] sticky left-0 bg-white z-10">
                          {item.producto.codigo_interno}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">
                          {item.producto.nombre}
                          <span className="text-[11px] text-[#64748B] block font-normal">
                            Unidad base: {item.producto.unidad_base}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium text-[#475569]">
                          [{item.ubicacion.codigo}] {item.ubicacion.nombre}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#1D4ED8] bg-[#DBEAFE]/20">
                          {item.cantidad_fisica.toFixed(3)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#A16207] bg-[#FEF3C7]/20">
                          {item.cantidad_reservada.toFixed(3)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#15803D] bg-[#DCFCE7]/20 text-sm">
                          {item.cantidad_disponible.toFixed(3)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge status={estadoStock} />
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setKardexProductoId(item.producto.id);
                              setTabActiva('kardex');
                            }}
                          >
                            Ver Kárdex →
                          </Button>
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PESTAÑA 2: KÁRDEX INMUTABLE */}
      {tabActiva === 'kardex' && (
        <div className="space-y-4">
          {/* Filtros de Kárdex */}
          <div className="bg-white p-4 rounded-card border border-[#E2E8F0] shadow-sm space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[#475569] font-semibold mb-1">Producto</label>
                <select
                  value={kardexProductoId}
                  onChange={(e) => setKardexProductoId(e.target.value)}
                  className="w-full min-h-[38px] p-2 border border-[#CBD5E1] rounded-field bg-white"
                >
                  <option value="">Todos los productos</option>
                  {productos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} ({p.codigo_interno})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#475569] font-semibold mb-1">Tipo de Operación</label>
                <select
                  value={kardexTipo}
                  onChange={(e) => setKardexTipo(e.target.value)}
                  className="w-full min-h-[38px] p-2 border border-[#CBD5E1] rounded-field bg-white"
                >
                  <option value="">Todos los tipos</option>
                  <option value="ENTRADA">ENTRADA (Compra/Ingreso)</option>
                  <option value="SALIDA">SALIDA (Despacho/Retiro)</option>
                  <option value="MERMA_BAJA">MERMA_BAJA (Daño/Vencido)</option>
                  <option value="TRASLADO_ENTRADA">TRASLADO_ENTRADA</option>
                  <option value="TRASLADO_SALIDA">TRASLADO_SALIDA</option>
                  <option value="AJUSTE">AJUSTE (Inventario físico)</option>
                  <option value="ASIGNACION_DISTRIBUCION">ASIGNACION_DISTRIBUCION</option>
                  <option value="VENTA_RUTA">VENTA_RUTA</option>
                  <option value="RETORNO_DISTRIBUCION">RETORNO_DISTRIBUCION</option>
                  <option value="DEVOLUCION_RUTA">DEVOLUCION_RUTA</option>
                  <option value="SOBRANTE_RUTA">SOBRANTE_RUTA</option>
                  <option value="ANULACION_DESPACHO">ANULACION_DESPACHO</option>
                </select>
              </div>

              <div>
                <label className="block text-[#475569] font-semibold mb-1">Usuario</label>
                <select
                  value={kardexUsuarioId}
                  onChange={(e) => setKardexUsuarioId(e.target.value)}
                  className="w-full min-h-[38px] p-2 border border-[#CBD5E1] rounded-field bg-white"
                >
                  <option value="">Todos los usuarios</option>
                  {usuarios.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre_completo} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#475569] font-semibold mb-1">Desde</label>
                <input
                  type="date"
                  value={fechaDesde}
                  onChange={(e) => setFechaDesde(e.target.value)}
                  className="w-full min-h-[38px] p-2 border border-[#CBD5E1] rounded-field"
                />
              </div>

              <div>
                <label className="block text-[#475569] font-semibold mb-1">Hasta</label>
                <input
                  type="date"
                  value={fechaHasta}
                  onChange={(e) => setFechaHasta(e.target.value)}
                  className="w-full min-h-[38px] p-2 border border-[#CBD5E1] rounded-field"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[#E2E8F0]">
              <Button
                variant="outline"
                size="sm"
                loading={isExportingCsv}
                loadingText="Exportando..."
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={handleExportarKardexCsv}
              >
                Exportar Kárdex (CSV)
              </Button>
            </div>
          </div>

          {/* Resumen de Saldo Inicial y Final del Periodo cuando aplica */}
          {kardexProductoId &&
            resumenPeriodo.saldo_inicial !== undefined &&
            resumenPeriodo.saldo_final !== undefined && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-600 font-semibold">
                  Balance del periodo consultado:
                </span>
                <div className="flex items-center gap-5 font-mono">
                  <span className="text-slate-700">
                    Saldo Inicial: <strong>{resumenPeriodo.saldo_inicial.toFixed(3)}</strong>
                  </span>
                  <span className="text-slate-900">
                    Saldo Final: <strong>{resumenPeriodo.saldo_final.toFixed(3)}</strong>
                  </span>
                </div>
              </div>
            )}

          {errorKardex && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                {errorKardex}
              </span>
              <button
                type="button"
                onClick={() => cargarKardex()}
                className="underline hover:text-rose-950"
              >
                Reintentar
              </button>
            </div>
          )}

          {errorConciliacion && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                {errorConciliacion}
              </span>
              <button
                type="button"
                onClick={() => cargarKardex()}
                className="underline hover:text-amber-950"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Widget de Conciliación Real en Vivo (sin valores quemados) */}
          {conciliacion && (
            <div
              className={`rounded-xl p-4 flex flex-col md:flex-row justify-between items-center gap-3 text-xs border ${
                conciliacion.conciliado
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-rose-50 border-rose-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {conciliacion.conciliado ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-700 flex-shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-rose-700 flex-shrink-0" />
                )}
                <div>
                  <h4
                    className={`font-bold ${
                      conciliacion.conciliado ? 'text-emerald-950' : 'text-rose-950'
                    }`}
                  >
                    {conciliacion.conciliado
                      ? 'Invariante Matemática Conciliada en Tiempo Real'
                      : '¡Discrepancia Detectada entre Kárdex y Saldo Físico!'}
                  </h4>
                  <p className={conciliacion.conciliado ? 'text-emerald-800' : 'text-rose-800'}>
                    {conciliacion.conciliado
                      ? 'SUM(Kárdex) coincide exactamente con el Saldo Físico materializado en BD'
                      : 'El saldo físico difiere de la suma histórica del Kárdex; requiere revisión administrativa'}
                  </p>
                </div>
              </div>
              <div
                className={`flex flex-wrap items-center gap-4 font-mono ${
                  conciliacion.conciliado ? 'text-emerald-950' : 'text-rose-950'
                }`}
              >
                <span>
                  Kárdex Acumulado: <strong>{conciliacion.total_kardex.toFixed(3)}</strong>
                </span>
                <span>
                  Físico Actual: <strong>{conciliacion.saldo_fisico.toFixed(3)}</strong>
                </span>
                <span
                  className={`px-2.5 py-1 text-white font-bold rounded-full text-[10px] ${
                    conciliacion.conciliado ? 'bg-emerald-600' : 'bg-rose-600'
                  }`}
                >
                  Discrepancia: {conciliacion.discrepancia > 0 ? '+' : ''}
                  {conciliacion.discrepancia.toFixed(3)} {conciliacion.conciliado ? '✓' : '⚠'}
                </span>
              </div>
            </div>
          )}

          {/* Tabla de Movimientos Kárdex (Append-Only) */}
          <div className="bg-white rounded-card border border-[#E2E8F0] shadow-sm overflow-hidden">
            <div className="px-4 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-medium text-[#64748B] sm:hidden">
              Deslice horizontalmente para ver cantidades, saldos y costos →
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F1F5F9] text-[#475569] font-bold uppercase tracking-wider text-[10px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 sticky left-0 bg-[#F1F5F9] z-10">Fecha</th>
                    <th className="px-4 py-3">Tipo</th>
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Almacén</th>
                    <th className="px-4 py-3 text-right">Cantidad</th>
                    <th className="px-4 py-3 text-right">Saldo Resultante</th>
                    <th className="px-4 py-3 text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        Costo Unit.
                        <Tooltip
                          label="¿Qué es Costo Unitario?"
                          content="Costo correspondiente a una unidad del producto"
                        />
                      </span>
                    </th>
                    <th className="px-4 py-3">Documento</th>
                    <th className="px-4 py-3">Motivo</th>
                    <th className="px-4 py-3">Usuario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-[#0F172A]">
                  {isLoadingKardex ? (
                    <tr>
                      <td colSpan={10} className="p-5">
                        <Skeleton rows={4} className="h-6 w-full" />
                      </td>
                    </tr>
                  ) : movimientos.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-4">
                        <EmptyState
                          title="No se registraron movimientos con los filtros aplicados"
                          description="Prueba ampliar el rango de fechas o limpiar el filtro de tipo o usuario."
                        />
                      </td>
                    </tr>
                  ) : (
                    movimientos.map((m) => {
                      const esPositivo = Number(m.cantidad_base) >= 0;
                      return (
                        <tr key={m.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 whitespace-nowrap text-[#64748B] font-mono text-[11px] sticky left-0 bg-white z-10">
                            {formatearFecha(m.fecha_operacion)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                esPositivo
                                  ? 'bg-[#DCFCE7] text-[#15803D]'
                                  : 'bg-[#FEE2E2] text-[#B91C1C]'
                              }`}
                            >
                              {m.tipo}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-[#0F172A]">
                            {m.producto.nombre}
                          </td>
                          <td className="px-4 py-3 text-[#475569]">{m.ubicacion.nombre}</td>
                          <td
                            className={`px-4 py-3 text-right font-mono font-bold ${
                              esPositivo ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {esPositivo
                              ? `+${Number(m.cantidad_base).toFixed(3)}`
                              : Number(m.cantidad_base).toFixed(3)}
                          </td>
                          <td
                            className="px-4 py-3 text-right font-mono font-bold text-[#0F172A]"
                            title={
                              m.saldo_previo !== undefined
                                ? `Saldo previo: ${Number(m.saldo_previo).toFixed(3)}`
                                : undefined
                            }
                          >
                            {m.saldo_posterior !== undefined && m.saldo_posterior !== null
                              ? Number(m.saldo_posterior).toFixed(3)
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-[#475569]">
                            {m.costo_unitario !== null && m.costo_unitario !== undefined
                              ? `S/ ${Number(m.costo_unitario).toFixed(2)}`
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600 font-mono text-[11px]">
                            {m.documento_tipo || '-'}
                          </td>
                          <td
                            className="px-4 py-3 text-slate-600 max-w-xs truncate"
                            title={m.motivo || ''}
                          >
                            {m.motivo || '-'}
                          </td>
                          <td className="px-4 py-3 text-slate-600 text-[11px]">
                            {m.usuario.nombre_completo || m.usuario.username}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
