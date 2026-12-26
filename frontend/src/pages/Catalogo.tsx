import React, { useEffect, useState } from 'react';
import {
  Boxes,
  Plus,
  X,
  Pencil,
  Power,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { catalogoApi } from '../api/services';
import { normalizeHttpError } from '../lib/httpError';
import { Categoria, Producto } from '../types';
import { Pagination } from '../components/Pagination';
import { useDebounce } from '../hooks/useDebounce';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchInput,
  Skeleton,
} from '../components/ui';

const POR_PAGINA = 15;

export const Catalogo: React.FC = () => {
  const { usuario } = useAuthStore();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [listasPrecio, setListasPrecio] = useState<any[]>([]);
  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<string>('');
  const [busqueda, setBusqueda] = useState<string>('');
  const busquedaDebounced = useDebounce(busqueda, 250);
  const [pagina, setPagina] = useState<number>(1);
  const [mostrarInactivos, setMostrarInactivos] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modales
  const [modalNuevoProducto, setModalNuevoProducto] = useState(false);
  const [modalEditarProducto, setModalEditarProducto] = useState(false);
  const [modalNuevaPresentacion, setModalNuevaPresentacion] = useState(false);
  const [modalAsignarPrecio, setModalAsignarPrecio] = useState(false);
  const [productoSeleccionado, setProductoSeleccionado] = useState<Producto | null>(null);
  const [confirmDesactivar, setConfirmDesactivar] = useState<Producto | null>(null);

  // Formularios
  const [formProd, setFormProd] = useState({
    codigo_interno: '',
    nombre: '',
    descripcion: '',
    unidad_base: 'litro',
    categoria_id: '',
    codigo_barras: '',
    stock_minimo: '10',
  });

  const [formEditProd, setFormEditProd] = useState({
    codigo_interno: '',
    nombre: '',
    descripcion: '',
    unidad_base: 'litro',
    categoria_id: '',
    codigo_barras: '',
    stock_minimo: '10',
  });

  const [formPres, setFormPres] = useState({
    nombre: 'Caja x12',
    factor: 12,
  });

  const [formPrecio, setFormPrecio] = useState({
    lista_precio_id: '',
    precio: '',
  });

  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const esVendedor = usuario?.rol === 'VENDEDOR';
  const puedeGestionarPrecios =
    usuario?.rol === 'ADMINISTRADOR_PROPIETARIO' ||
    usuario?.rol === 'ADMINISTRADOR_SECUNDARIO';

  const cargarDatos = async (incluirInactivos = mostrarInactivos) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [cats, prods, listas] = await Promise.all([
        catalogoApi.listarCategorias(),
        catalogoApi.listarProductos(undefined, !incluirInactivos),
        catalogoApi.listarListasPrecio(),
      ]);
      setCategorias(cats);
      setProductos(prods);
      setListasPrecio(listas);
    } catch (err) {
      setLoadError(
        normalizeHttpError(err, { fallbackMessage: 'No se pudo cargar el catálogo.' }).message,
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    cargarDatos(mostrarInactivos);
  }, [mostrarInactivos]);

  const handleCrearProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    setMensaje(null);
    setIsSubmitting(true);
    try {
      await catalogoApi.crearProducto({
        codigo_interno: formProd.codigo_interno.trim().toUpperCase(),
        nombre: formProd.nombre.trim(),
        descripcion: formProd.descripcion.trim() || undefined,
        unidad_base: formProd.unidad_base,
        categoria_id: formProd.categoria_id,
        codigo_barras: formProd.codigo_barras?.trim() || undefined,
        stock_minimo: formProd.stock_minimo ? Number(formProd.stock_minimo) : 10,
      });
      setMensaje({ tipo: 'ok', texto: 'Producto creado exitosamente.' });
      setModalNuevoProducto(false);
      setFormProd({
        codigo_interno: '',
        nombre: '',
        descripcion: '',
        unidad_base: 'litro',
        categoria_id: '',
        codigo_barras: '',
        stock_minimo: '10',
      });
      cargarDatos();
    } catch (err: any) {
      setMensaje({
        tipo: 'error',
        texto: err.response?.data?.message || 'Error al crear producto.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const abrirModalEditar = (prod: Producto) => {
    setProductoSeleccionado(prod);
    setFormEditProd({
      codigo_interno: prod.codigo_interno,
      nombre: prod.nombre,
      descripcion: prod.descripcion || '',
      unidad_base: prod.unidad_base,
      categoria_id: prod.categoria_id,
      codigo_barras: prod.codigo_barras || '',
      stock_minimo: String(prod.stock_minimo ?? 10),
    });
    setModalEditarProducto(true);
  };

  const handleEditarProducto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productoSeleccionado) return;
    setMensaje(null);
    setIsSubmitting(true);
    try {
      await catalogoApi.actualizarProducto(productoSeleccionado.id, {
        codigo_interno: formEditProd.codigo_interno.trim().toUpperCase(),
        nombre: formEditProd.nombre.trim(),
        descripcion: formEditProd.descripcion.trim() || null,
        unidad_base: formEditProd.unidad_base,
        categoria_id: formEditProd.categoria_id,
        codigo_barras: formEditProd.codigo_barras.trim() || null,
        stock_minimo: Number(formEditProd.stock_minimo) || 0,
      });
      setMensaje({
        tipo: 'ok',
        texto: `Producto '${formEditProd.nombre.trim()}' actualizado correctamente.`,
      });
      setModalEditarProducto(false);
      cargarDatos();
    } catch (err: any) {
      setMensaje({
        tipo: 'error',
        texto: err.response?.data?.message || 'Error al actualizar producto.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAlternarActivo = async (prod: Producto) => {
    setMensaje(null);
    setIsSubmitting(true);
    try {
      const nuevoEstado = !prod.activo;
      await catalogoApi.actualizarProducto(prod.id, { activo: nuevoEstado });
      const msg = `Producto '${prod.nombre}' ${nuevoEstado ? 'activado' : 'desactivado'} correctamente.`;
      setMensaje({ tipo: 'ok', texto: msg });
      toast.success(msg);
      setConfirmDesactivar(null);
      cargarDatos();
    } catch (err: any) {
      const msg = normalizeHttpError(err, {
        fallbackMessage: 'No se pudo cambiar el estado del producto.',
      }).message;
      setMensaje({ tipo: 'error', texto: msg });
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCrearPresentacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productoSeleccionado) return;
    setMensaje(null);
    setIsSubmitting(true);
    try {
      await catalogoApi.crearPresentacion(productoSeleccionado.id, {
        nombre: formPres.nombre.trim(),
        factor: Number(formPres.factor),
      });
      setMensaje({ tipo: 'ok', texto: 'Presentación agregada exitosamente.' });
      setModalNuevaPresentacion(false);
      cargarDatos();
    } catch (err: any) {
      setMensaje({
        tipo: 'error',
        texto: err.response?.data?.message || 'Error al agregar presentación.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAsignarPrecio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productoSeleccionado) return;
    setMensaje(null);
    setIsSubmitting(true);
    try {
      await catalogoApi.asignarPrecio({
        producto_id: productoSeleccionado.id,
        lista_precio_id: formPrecio.lista_precio_id,
        precio: parseFloat(formPrecio.precio),
      });
      setMensaje({ tipo: 'ok', texto: 'Precio asignado correctamente.' });
      setModalAsignarPrecio(false);
      cargarDatos();
    } catch (err: any) {
      setMensaje({
        tipo: 'error',
        texto: err.response?.data?.message || 'Error al asignar precio.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  useEffect(() => {
    setPagina(1);
  }, [busquedaDebounced, categoriaSeleccionada, mostrarInactivos]);

  const qLower = busquedaDebounced.toLowerCase().trim();
  const productosFiltrados = productos.filter((p) => {
    const matchCat = categoriaSeleccionada ? p.categoria_id === categoriaSeleccionada : true;
    const matchBusqueda =
      !qLower ||
      p.nombre.toLowerCase().includes(qLower) ||
      p.codigo_interno.toLowerCase().includes(qLower) ||
      (p.descripcion || '').toLowerCase().includes(qLower);
    return matchCat && matchBusqueda;
  });

  const productosPaginados = productosFiltrados.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );

  const hayFiltrosActivos = Boolean(busqueda.trim() || categoriaSeleccionada || mostrarInactivos);
  const limpiarFiltros = () => {
    setBusqueda('');
    setCategoriaSeleccionada('');
    setMostrarInactivos(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Catálogo de Productos & Precios"
        description="Gestión de unidades base, ingrediente activo, presentaciones comerciales y listas de precios"
        icon={<Boxes className="w-6 h-6" />}
        breadcrumbs={[{ label: 'Catálogo & Precios' }]}
        actions={
          !esVendedor ? (
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => setModalNuevoProducto(true)}
            >
              Nuevo producto
            </Button>
          ) : undefined
        }
      />

      {mensaje && (
        <Alert
          variant={mensaje.tipo === 'ok' ? 'success' : 'danger'}
          onClose={() => setMensaje(null)}
        >
          {mensaje.texto}
        </Alert>
      )}

      {loadError && <ErrorState message={loadError} onRetry={() => cargarDatos()} />}

      {/* Filtros */}
      <div className="bg-white p-4 rounded-card border border-[#E2E8F0] shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <SearchInput
          value={busqueda}
          onChange={setBusqueda}
          placeholder="Buscar por código, nombre comercial o ingrediente activo..."
          ariaLabel="Buscar productos en catálogo"
          className="flex-1"
        />

        <div className="w-full sm:w-56">
          <select
            aria-label="Filtrar por categoría"
            value={categoriaSeleccionada}
            onChange={(e) => setCategoriaSeleccionada(e.target.value)}
            className="w-full min-h-[40px] px-3 py-2 text-xs sm:text-[13px] border border-[#CBD5E1] rounded-field bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
          >
            <option value="">Todas las Categorías</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>

        {!esVendedor && (
          <label className="flex items-center gap-2 text-xs font-semibold text-[#475569] cursor-pointer select-none whitespace-nowrap px-2 min-h-[40px]">
            <input
              type="checkbox"
              checked={mostrarInactivos}
              onChange={(e) => setMostrarInactivos(e.target.checked)}
              className="rounded border-[#CBD5E1] text-[#166534] focus:ring-[#166534]"
            />
            Mostrar inactivos
          </label>
        )}

        {hayFiltrosActivos && (
          <Button
            variant="ghost"
            size="sm"
            onClick={limpiarFiltros}
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Limpiar filtros
          </Button>
        )}
      </div>

      {/* Tabla de Productos */}
      <div className="bg-white rounded-card border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F1F5F9] text-[#475569] font-bold uppercase tracking-wider text-[11px] border-b border-[#E2E8F0]">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Categoría</th>
                <th className="px-4 py-3">Unidad Base</th>
                <th className="px-4 py-3 text-right">Precios (Listas)</th>
                <th className="px-4 py-3">Presentaciones</th>
                <th className="px-4 py-3">Estado</th>
                {!esVendedor && <th className="px-4 py-3 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-[#0F172A]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-5">
                    <Skeleton rows={4} className="h-7 w-full" />
                  </td>
                </tr>
              ) : productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-4">
                    <EmptyState
                      title="No se encontraron productos coincidentes"
                      description="Prueba limpiar los filtros de búsqueda o registra un nuevo producto."
                      action={
                        hayFiltrosActivos ? (
                          <Button variant="outline" size="sm" onClick={limpiarFiltros}>
                            Limpiar filtros
                          </Button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                productosPaginados.map((prod) => (
                  <tr
                    key={prod.id}
                    className={`hover:bg-slate-50 ${!prod.activo ? 'opacity-60 bg-slate-50/50' : ''}`}
                  >
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">
                      {prod.codigo_interno}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {prod.nombre}
                      {prod.descripcion && (
                        <span className="block text-[10px] text-slate-500 font-normal">
                          {prod.descripcion}
                        </span>
                      )}
                      {prod.codigo_barras && (
                        <span className="block text-[10px] text-slate-400 font-mono">
                          Barras: {prod.codigo_barras}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {prod.categoria?.nombre || '-'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-medium">
                        {prod.unidad_base}
                      </span>
                      {prod.stock_minimo !== undefined && (
                        <span className="block text-[10px] text-slate-400 mt-0.5">
                          Mín: {prod.stock_minimo}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        {prod.precios && prod.precios.length > 0 ? (
                          prod.precios.map((pr) => (
                            <span
                              key={pr.id}
                              className="inline-flex items-center justify-between gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold"
                            >
                              <span>{pr.lista_codigo}:</span>
                              <span className="font-mono font-bold">
                                S/ {Number(pr.precio).toFixed(2)}
                              </span>
                            </span>
                          ))
                        ) : (
                          <span className="text-amber-600 italic text-[11px] font-medium">
                            Sin precio asignado
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {prod.presentacion && prod.presentacion.length > 0 ? (
                          prod.presentacion.map((pr) => (
                            <span
                              key={pr.id}
                              className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-medium"
                            >
                              {pr.nombre} (x{Number(pr.factor)})
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">
                            Solo unidad base
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge status={prod.activo ? 'activo' : 'inactivo'} />
                    </td>
                    {!esVendedor && (
                      <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => abrirModalEditar(prod)}
                          title="Editar producto"
                          className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded border border-slate-300 transition-colors inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          Editar
                        </button>
                        <button
                          onClick={() =>
                            prod.activo ? setConfirmDesactivar(prod) : handleAlternarActivo(prod)
                          }
                          title={prod.activo ? 'Desactivar producto' : 'Activar producto'}
                          className={`px-2 py-1 text-[11px] font-semibold rounded border transition-colors inline-flex items-center gap-1 ${
                            prod.activo
                              ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                              : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          {prod.activo ? 'Desactivar' : 'Activar'}
                        </button>
                        <button
                          onClick={() => {
                            setProductoSeleccionado(prod);
                            setModalNuevaPresentacion(true);
                          }}
                          className="px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded border border-indigo-200 transition-colors"
                        >
                          + Pres.
                        </button>
                        {puedeGestionarPrecios && (
                          <button
                            onClick={() => {
                              setProductoSeleccionado(prod);
                              setFormPrecio({ lista_precio_id: '', precio: '' });
                              setModalAsignarPrecio(true);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded border border-emerald-200 transition-colors"
                          >
                            S/ Precio
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          paginaActual={pagina}
          totalRegistros={productosFiltrados.length}
          porPagina={POR_PAGINA}
          onCambiarPagina={setPagina}
        />
      </div>

      {/* MODAL: Nuevo Producto */}
      {modalNuevoProducto && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-800 text-sm">Registrar Nuevo Producto</h3>
              <button onClick={() => setModalNuevoProducto(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCrearProducto} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Código Interno *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. FERT-UREA-01"
                  value={formProd.codigo_interno}
                  onChange={(e) => setFormProd({ ...formProd, codigo_interno: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre Comercial *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Urea Granulada 46% N 50kg"
                  value={formProd.nombre}
                  onChange={(e) => setFormProd({ ...formProd, nombre: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ingrediente Activo / Descripción (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="ej. Calcio Boro / Glifosato 480 SL / NPK 20-20-20"
                  value={formProd.descripcion}
                  onChange={(e) => setFormProd({ ...formProd, descripcion: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Categoría *
                  </label>
                  <select
                    required
                    value={formProd.categoria_id}
                    onChange={(e) => setFormProd({ ...formProd, categoria_id: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 bg-white"
                  >
                    <option value="">Seleccione...</option>
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unidad Base *
                  </label>
                  <select
                    required
                    value={formProd.unidad_base}
                    onChange={(e) => setFormProd({ ...formProd, unidad_base: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 bg-white"
                  >
                    <option value="litro">litro</option>
                    <option value="botella">botella</option>
                    <option value="saco">saco</option>
                    <option value="kg">kg</option>
                    <option value="gramo">gramo</option>
                    <option value="unidad">unidad</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stock Mínimo Alerta
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formProd.stock_minimo}
                    onChange={(e) => setFormProd({ ...formProd, stock_minimo: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Código de Barras
                  </label>
                  <input
                    type="text"
                    placeholder="Opcional"
                    value={formProd.codigo_barras}
                    onChange={(e) => setFormProd({ ...formProd, codigo_barras: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalNuevoProducto(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'Guardando...' : 'Guardar Producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Editar Producto */}
      {modalEditarProducto && productoSeleccionado && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-800 text-sm">
                Editar Producto: {productoSeleccionado.codigo_interno}
              </h3>
              <button onClick={() => setModalEditarProducto(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleEditarProducto} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Código Interno *
                </label>
                <input
                  type="text"
                  required
                  value={formEditProd.codigo_interno}
                  onChange={(e) =>
                    setFormEditProd({ ...formEditProd, codigo_interno: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre Comercial *
                </label>
                <input
                  type="text"
                  required
                  value={formEditProd.nombre}
                  onChange={(e) => setFormEditProd({ ...formEditProd, nombre: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ingrediente Activo / Descripción
                </label>
                <input
                  type="text"
                  placeholder="ej. Calcio Boro / Glifosato 480 SL"
                  value={formEditProd.descripcion}
                  onChange={(e) =>
                    setFormEditProd({ ...formEditProd, descripcion: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Categoría *
                  </label>
                  <select
                    required
                    value={formEditProd.categoria_id}
                    onChange={(e) =>
                      setFormEditProd({ ...formEditProd, categoria_id: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 bg-white"
                  >
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unidad Base *
                  </label>
                  <select
                    required
                    value={formEditProd.unidad_base}
                    onChange={(e) =>
                      setFormEditProd({ ...formEditProd, unidad_base: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 bg-white"
                  >
                    <option value="litro">litro</option>
                    <option value="botella">botella</option>
                    <option value="saco">saco</option>
                    <option value="kg">kg</option>
                    <option value="gramo">gramo</option>
                    <option value="unidad">unidad</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Stock Mínimo Alerta
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formEditProd.stock_minimo}
                    onChange={(e) =>
                      setFormEditProd({ ...formEditProd, stock_minimo: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Código de Barras
                  </label>
                  <input
                    type="text"
                    placeholder="Opcional"
                    value={formEditProd.codigo_barras}
                    onChange={(e) =>
                      setFormEditProd({ ...formEditProd, codigo_barras: e.target.value })
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalEditarProducto(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Nueva Presentación */}
      {modalNuevaPresentacion && productoSeleccionado && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full border border-slate-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-800 text-sm">
                Agregar Presentación a {productoSeleccionado.nombre}
              </h3>
              <button onClick={() => setModalNuevaPresentacion(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCrearPresentacion} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre de Presentación (ej. Caja x12)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Caja x12"
                  value={formPres.nombre}
                  onChange={(e) => setFormPres({ ...formPres, nombre: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Factor de Conversión ({productoSeleccionado.unidad_base}s por presentación)
                </label>
                <input
                  type="number"
                  min="0.001"
                  step="any"
                  required
                  value={formPres.factor}
                  onChange={(e) =>
                    setFormPres({ ...formPres, factor: parseFloat(e.target.value) || 1 })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 font-bold"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalNuevaPresentacion(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'Guardando...' : 'Agregar Presentación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Asignar Precio */}
      {modalAsignarPrecio && productoSeleccionado && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full border border-slate-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100">
              <h3 className="font-bold text-slate-800 text-sm">
                Asignar Precio a {productoSeleccionado.nombre}
              </h3>
              <button onClick={() => setModalAsignarPrecio(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleAsignarPrecio} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Lista de Precio *
                </label>
                <select
                  required
                  value={formPrecio.lista_precio_id}
                  onChange={(e) =>
                    setFormPrecio({ ...formPrecio, lista_precio_id: e.target.value })
                  }
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 bg-white"
                >
                  <option value="">Seleccione lista...</option>
                  {listasPrecio.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.nombre} ({lp.codigo})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Precio Unitario en Soles (S/ por {productoSeleccionado.unidad_base})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={formPrecio.precio}
                  onChange={(e) => setFormPrecio({ ...formPrecio, precio: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:ring-1 focus:ring-emerald-500 font-mono font-bold"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalAsignarPrecio(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded shadow disabled:opacity-50"
                >
                  {isSubmitting ? 'Guardando...' : 'Guardar Precio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDesactivar)}
        onClose={() => setConfirmDesactivar(null)}
        onConfirm={() => confirmDesactivar && handleAlternarActivo(confirmDesactivar)}
        title="Desactivar producto del catálogo"
        message={
          confirmDesactivar
            ? `¿Confirmas desactivar '${confirmDesactivar.nombre}'? Dejará de mostrarse para nuevas ventas o proformas hasta que lo reactives.`
            : ''
        }
        confirmText="Sí, desactivar"
        isDestructive
        isLoading={isSubmitting}
      />
    </div>
  );
};
