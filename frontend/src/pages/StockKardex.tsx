import React, { useEffect, useState } from 'react';
import {
  Layers,
  Search,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { useWarehouseStore } from '../store/warehouseStore';
import { stockApi, kardexApi, catalogoApi, usuariosApi } from '../api/services';
import { StockItem, MovimientoKardex, Producto } from '../types';

export const StockKardex: React.FC = () => {
  const { almacenActivo } = useWarehouseStore();
  const [tabActiva, setTabActiva] = useState<'saldos' | 'kardex'>('saldos');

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
  const [usuarios, setUsuarios] = useState<Array<{ id: string; nombre_completo: string; username: string }>>([]);
  const [kardexProductoId, setKardexProductoId] = useState('');
  const [kardexTipo, setKardexTipo] = useState('');
  const [kardexUsuarioId, setKardexUsuarioId] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [isLoadingKardex, setIsLoadingKardex] = useState(false);

  // Conciliación real en vivo desde el backend
  const [conciliacion, setConciliacion] = useState<{
    total_kardex: number;
    saldo_fisico: number;
    discrepancia: number;
    conciliado: boolean;
  } | null>(null);

  const cargarSaldos = async () => {
    setIsLoadingSaldos(true);
    try {
      const data = await stockApi.consultar(almacenActivo?.id);
      setSaldos(data);
    } catch (err) {
      console.error('Error al cargar saldos:', err);
    } finally {
      setIsLoadingSaldos(false);
    }
  };

  const cargarKardex = async () => {
    setIsLoadingKardex(true);
    try {
      const res = await kardexApi.consultar({
        producto_id: kardexProductoId || undefined,
        ubicacion_id: almacenActivo?.id || undefined,
        tipo: kardexTipo || undefined,
        usuario_id: kardexUsuarioId || undefined,
        fecha_desde: fechaDesde || undefined,
        fecha_hasta: fechaHasta || undefined,
        limit: 50,
      });
      setMovimientos(res.items || []);
      setResumenPeriodo({
        saldo_inicial:
          res.saldo_inicial_periodo !== undefined ? Number(res.saldo_inicial_periodo) : undefined,
        saldo_final:
          res.saldo_final_periodo !== undefined ? Number(res.saldo_final_periodo) : undefined,
      });

      if (kardexProductoId && almacenActivo?.id) {
        const conc = await kardexApi.conciliar(kardexProductoId, almacenActivo.id);
        const discrepanciaNum = Number(conc.discrepancia ?? 0);
        setConciliacion({
          total_kardex: Number(conc.total_kardex ?? 0),
          saldo_fisico: Number(conc.saldo_fisico ?? 0),
          discrepancia: discrepanciaNum,
          conciliado:
            conc.conciliado !== undefined
              ? Boolean(conc.conciliado)
              : Math.abs(discrepanciaNum) < 0.0005,
        });
      } else {
        setConciliacion(null);
      }
    } catch (err) {
      console.error('Error al cargar Kárdex:', err);
    } finally {
      setIsLoadingKardex(false);
    }
  };

  useEffect(() => {
    catalogoApi.listarProductos().then(setProductos).catch(console.error);
    usuariosApi.listarTrabajadoresActivos().then(setUsuarios).catch(() => {});
  }, []);

  useEffect(() => {
    if (tabActiva === 'saldos') {
      cargarSaldos();
    } else {
      cargarKardex();
    }
  }, [tabActiva, almacenActivo?.id, kardexProductoId, kardexTipo, kardexUsuarioId, fechaDesde, fechaHasta]);

  const saldosFiltrados = saldos.filter(
    (s) =>
      s.producto.nombre.toLowerCase().includes(filtroProducto.toLowerCase()) ||
      s.producto.codigo_interno.toLowerCase().includes(filtroProducto.toLowerCase()),
  );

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
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Layers className="w-6 h-6 text-emerald-600" />
            Control de Stock & Kárdex Inmutable
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Muestra continua del triple saldo (Físico, Reservado, Disponible) y libro mayor
          </p>
        </div>

        {/* Pestañas */}
        <div className="flex bg-slate-200/80 p-1 rounded-lg text-xs font-bold">
          <button
            onClick={() => setTabActiva('saldos')}
            className={`px-4 py-1.5 rounded-md transition-all ${
              tabActiva === 'saldos'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Matriz de Triple Saldo
          </button>
          <button
            onClick={() => setTabActiva('kardex')}
            className={`px-4 py-1.5 rounded-md transition-all ${
              tabActiva === 'kardex'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Libro de Kárdex (Histórico)
          </button>
        </div>
      </div>

      {/* PESTAÑA 1: SALDOS */}
      {tabActiva === 'saldos' && (
        <div className="space-y-4">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Buscar existencias por producto o código..."
              value={filtroProducto}
              onChange={(e) => setFiltroProducto(e.target.value)}
              className="w-full text-xs text-slate-800 focus:outline-none"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Código</th>
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Almacén</th>
                    <th className="px-4 py-3 text-right text-blue-900 bg-blue-50/50">
                      Stock Físico
                    </th>
                    <th className="px-4 py-3 text-right text-amber-900 bg-amber-50/50">
                      Stock Reservado
                    </th>
                    <th className="px-4 py-3 text-right text-emerald-900 bg-emerald-50/50">
                      Stock Disponible
                    </th>
                    <th className="px-4 py-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {isLoadingSaldos ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        Cargando saldos...
                      </td>
                    </tr>
                  ) : saldosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No hay existencias registradas para los criterios seleccionados.
                      </td>
                    </tr>
                  ) : (
                    saldosFiltrados.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900">
                          {item.producto.codigo_interno}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {item.producto.nombre}
                          <span className="text-[10px] text-slate-400 block font-normal">
                            Unidad base: {item.producto.unidad_base}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-600">
                          [{item.ubicacion.codigo}] {item.ubicacion.nombre}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-blue-800 bg-blue-50/30">
                          {item.cantidad_fisica.toFixed(3)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-800 bg-amber-50/30">
                          {item.cantidad_reservada.toFixed(3)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-extrabold text-emerald-700 bg-emerald-50/30 text-sm">
                          {item.cantidad_disponible.toFixed(3)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={() => {
                              setKardexProductoId(item.producto.id);
                              setTabActiva('kardex');
                            }}
                            className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 hover:underline"
                          >
                            Ver Kárdex →
                          </button>
                        </td>
                      </tr>
                    ))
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
          {/* Filtros de Kárdex (incluye Usuario Responsable RF-056) */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 font-semibold mb-1">Producto</label>
              <select
                value={kardexProductoId}
                onChange={(e) => setKardexProductoId(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg bg-white"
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
              <label className="block text-slate-500 font-semibold mb-1">Tipo de Operación</label>
              <select
                value={kardexTipo}
                onChange={(e) => setKardexTipo(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg bg-white"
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
              <label className="block text-slate-500 font-semibold mb-1">Usuario Responsable</label>
              <select
                value={kardexUsuarioId}
                onChange={(e) => setKardexUsuarioId(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Todos los usuarios</option>
                {usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre_completo} ({u.username})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-slate-500 font-semibold mb-1">Desde</label>
              <input
                type="date"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-slate-500 font-semibold mb-1">Hasta</label>
              <input
                type="date"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg"
              />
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
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Tipo</th>
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Almacén</th>
                    <th className="px-4 py-3 text-right">Cantidad</th>
                    <th className="px-4 py-3 text-right">Costo Unit.</th>
                    <th className="px-4 py-3">Documento</th>
                    <th className="px-4 py-3">Motivo</th>
                    <th className="px-4 py-3">Usuario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {isLoadingKardex ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        Cargando movimientos...
                      </td>
                    </tr>
                  ) : movimientos.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                        No se registraron movimientos con los filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    movimientos.map((m) => {
                      const esPositivo = Number(m.cantidad_base) >= 0;
                      return (
                        <tr key={m.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                            {formatearFecha(m.fecha_operacion)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                esPositivo
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {m.tipo}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {m.producto.nombre}
                          </td>
                          <td className="px-4 py-3 text-slate-600">{m.ubicacion.nombre}</td>
                          <td
                            className={`px-4 py-3 text-right font-mono font-bold ${
                              esPositivo ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {esPositivo
                              ? `+${Number(m.cantidad_base).toFixed(3)}`
                              : Number(m.cantidad_base).toFixed(3)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-slate-700">
                            {m.costo_unitario !== null && m.costo_unitario !== undefined
                              ? `S/ ${Number(m.costo_unitario).toFixed(2)}`
                              : '-'}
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
