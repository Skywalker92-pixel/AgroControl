import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSearch,
  RefreshCw,
  Filter,
  Eye,
  X,
  Globe,
  Shield,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import { auditoriaApi, usuariosApi } from '../api/services';
import { AuditoriaSistemaItem, AccionAuditoriaSistema, Usuario } from '../types';
import { Pagination } from '../components/Pagination';

const ACCIONES_OPCIONES: AccionAuditoriaSistema[] = [
  'LOGIN',
  'LOGOUT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'AJUSTE',
  'ANULACION',
  'CAMBIO_PASSWORD',
  'RESET_PASSWORD',
  'RESOLUCION',
];

const ENTIDADES_SUGERIDAS = [
  { valor: '', etiqueta: 'Todas las entidades' },
  { valor: 'usuario', etiqueta: 'Usuarios y Sesiones (usuario)' },
  { valor: 'producto', etiqueta: 'Productos (producto)' },
  { valor: 'categoria', etiqueta: 'Categorías (categoria)' },
  { valor: 'presentacion', etiqueta: 'Presentaciones (presentacion)' },
  { valor: 'lista_precio', etiqueta: 'Listas de Precio (lista_precio)' },
  { valor: 'precio_producto', etiqueta: 'Precios Asignados (precio_producto)' },
  { valor: 'kardex_movimiento', etiqueta: 'Movimientos Inventario / Kárdex' },
  { valor: 'ubicacion', etiqueta: 'Almacenes y Zonas (ubicacion)' },
  { valor: 'configuracion_empresa', etiqueta: 'Configuración de Empresa' },
  { valor: 'cliente', etiqueta: 'Clientes (cliente)' },
  { valor: 'proforma', etiqueta: 'Proformas y Despacho (proforma)' },
  { valor: 'carga_distribucion', etiqueta: 'Cargas de Distribución' },
  { valor: 'liquidacion', etiqueta: 'Liquidaciones de Ruta' },
];

const ACCION_ESTILOS: Record<string, string> = {
  LOGIN: 'bg-sky-50 text-sky-700 border-sky-200',
  LOGOUT: 'bg-slate-100 text-slate-700 border-slate-200',
  INSERT: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  UPDATE: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DELETE: 'bg-rose-50 text-rose-700 border-rose-200',
  ANULACION: 'bg-rose-50 text-rose-800 border-rose-200',
  AJUSTE: 'bg-amber-50 text-amber-800 border-amber-200',
  CAMBIO_PASSWORD: 'bg-purple-50 text-purple-700 border-purple-200',
  RESET_PASSWORD: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
  RESOLUCION: 'bg-teal-50 text-teal-700 border-teal-200',
};

export const Auditoria: React.FC = () => {
  const [registros, setRegistros] = useState<AuditoriaSistemaItem[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 25;

  const [entidad, setEntidad] = useState('');
  const [accion, setAccion] = useState('');
  const [usuarioId, setUsuarioId] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detalleSeleccionado, setDetalleSeleccionado] = useState<AuditoriaSistemaItem | null>(null);

  useEffect(() => {
    usuariosApi
      .listar()
      .then((list) => setUsuarios(list || []))
      .catch(() => {
        // Selector opcional
      });
  }, []);

  const cargarAuditoria = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params: Record<string, string | number> = {
        page,
        limit,
      };
      if (entidad) params.entidad = entidad;
      if (accion) params.accion = accion;
      if (usuarioId) params.usuario_id = usuarioId;
      if (desde) params.desde = `${desde}T00:00:00.000Z`;
      if (hasta) params.hasta = `${hasta}T23:59:59.999Z`;

      const resp = await auditoriaApi.consultar(params);
      setRegistros(resp.items || []);
      setTotal(resp.total || 0);
    } catch (err: any) {
      setErrorMsg(
        err.response?.data?.message || 'No se pudo consultar la bitácora de auditoría.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [page, limit, entidad, accion, usuarioId, desde, hasta]);

  useEffect(() => {
    cargarAuditoria();
  }, [cargarAuditoria]);

  const limpiarFiltros = () => {
    setEntidad('');
    setAccion('');
    setUsuarioId('');
    setDesde('');
    setHasta('');
    setPage(1);
  };

  const formatearFechaHora = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('es-PE', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <FileSearch className="w-6 h-6 text-emerald-700" />
            Bitácora General de Auditoría
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Trazabilidad inmutable de inicios de sesión, cambios transaccionales, usuario responsable e IP de origen
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
            {total} evento(s)
          </span>
          <button
            type="button"
            onClick={cargarAuditoria}
            disabled={isLoading}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-lg text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 bg-rose-50 text-rose-800 border border-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Barra de Filtros */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-emerald-700" />
            Filtros de Búsqueda Forense
          </span>
          {(entidad || accion || usuarioId || desde || hasta) && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:underline"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 font-semibold mb-1">Entidad</label>
            <select
              value={entidad}
              onChange={(e) => {
                setEntidad(e.target.value);
                setPage(1);
              }}
              className="w-full p-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
            >
              {ENTIDADES_SUGERIDAS.map((opt) => (
                <option key={opt.valor} value={opt.valor}>
                  {opt.etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 font-semibold mb-1">Acción</label>
            <select
              value={accion}
              onChange={(e) => {
                setAccion(e.target.value);
                setPage(1);
              }}
              className="w-full p-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
            >
              <option value="">Todas las acciones</option>
              {ACCIONES_OPCIONES.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-500 font-semibold mb-1">Usuario</label>
            <select
              value={usuarioId}
              onChange={(e) => {
                setUsuarioId(e.target.value);
                setPage(1);
              }}
              className="w-full p-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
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
            <label className="block text-slate-500 font-semibold mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Desde
            </label>
            <input
              type="date"
              value={desde}
              onChange={(e) => {
                setDesde(e.target.value);
                setPage(1);
              }}
              className="w-full p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-slate-500 font-semibold mb-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Hasta
            </label>
            <input
              type="date"
              value={hasta}
              onChange={(e) => {
                setHasta(e.target.value);
                setPage(1);
              }}
              className="w-full p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>
        </div>
      </div>

      {/* Tabla de Eventos de Auditoría */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3">Fecha y Hora</th>
                <th className="px-4 py-3">Acción</th>
                <th className="px-4 py-3">Entidad / Registro</th>
                <th className="px-4 py-3">Usuario Responsable</th>
                <th className="px-4 py-3">IP Origen</th>
                <th className="px-4 py-3 text-right">Evidencia JSON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Consultando bitácora de auditoría...
                  </td>
                </tr>
              ) : registros.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No se encontraron registros de auditoría para los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                registros.map((item) => {
                  const badgeClass =
                    ACCION_ESTILOS[item.accion] || 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {formatearFechaHora(item.fecha)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}`}
                        >
                          {item.accion}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-slate-800 block">{item.entidad}</span>
                        <span
                          className="font-mono text-[10px] text-slate-400 block truncate max-w-[200px]"
                          title={item.registro_id}
                        >
                          ID: {item.registro_id}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {item.usuario ? (
                          <div>
                            <span className="font-semibold text-slate-800 block">
                              {item.usuario.nombre_completo}
                            </span>
                            <span className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                              <Shield className="w-3 h-3 text-emerald-600" />@{item.usuario.username}{' '}
                              · {item.usuario.rol}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">Sistema / No autenticado</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-700">
                          <Globe className="w-3 h-3 text-slate-500" />
                          {item.ip_origen || 'N/D'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetalleSeleccionado(item)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Ver Detalle
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          paginaActual={page}
          totalRegistros={total}
          porPagina={limit}
          onCambiarPagina={(nueva) => setPage(nueva)}
        />
      </div>

      {/* Modal de Inspección Antes / Después */}
      {detalleSeleccionado && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                  <FileSearch className="w-4 h-4 text-emerald-700" />
                  Detalle de Evento Auditado —{' '}
                  <span className="font-mono text-emerald-700">{detalleSeleccionado.accion}</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Entidad: <strong>{detalleSeleccionado.entidad}</strong> · Fecha:{' '}
                  {formatearFechaHora(detalleSeleccionado.fecha)} · IP:{' '}
                  <span className="font-mono">{detalleSeleccionado.ip_origen || 'N/D'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetalleSeleccionado(null)}
                className="p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <h4 className="font-bold text-slate-700 mb-1.5 uppercase text-[10px] tracking-wider">
                  Valor Anterior
                </h4>
                <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto min-h-[160px] whitespace-pre-wrap break-words">
                  {detalleSeleccionado.valor_anterior
                    ? JSON.stringify(detalleSeleccionado.valor_anterior, null, 2)
                    : 'null (Sin estado previo)'}
                </pre>
              </div>

              <div>
                <h4 className="font-bold text-emerald-800 mb-1.5 uppercase text-[10px] tracking-wider">
                  Valor Nuevo Registrado
                </h4>
                <pre className="p-3 rounded-lg bg-slate-900 text-emerald-200 font-mono text-[11px] overflow-x-auto min-h-[160px] whitespace-pre-wrap break-words">
                  {detalleSeleccionado.valor_nuevo
                    ? JSON.stringify(detalleSeleccionado.valor_nuevo, null, 2)
                    : 'null'}
                </pre>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setDetalleSeleccionado(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-lg transition-colors"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
