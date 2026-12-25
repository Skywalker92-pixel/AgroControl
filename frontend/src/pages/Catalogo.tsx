import React, { useEffect, useState } from 'react';
import {
  Boxes,
  Plus,
  Search,
  AlertCircle,
  CheckCircle2,
  X,
  Pencil,
  Power,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { catalogoApi } from '../api/services';
import { Categoria, Producto } from '../types';
import { Pagination } from '../components/Pagination';
import { useDebounce } from '../hooks/useDebounce';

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
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modales
  const [modalNuevoProducto, setModalNuevoProducto] = useState(false);
  const [modalEditarProducto, setModalEditarProducto] = useState(false);
  const [modalNuevaPresentacion, setModalNuevaPresentacion] = useState(false);
  const [modalAsignarPrecio, setModalAsignarPrecio] = useState(false);
  const [productoSeleccionado, setProductoSeleccionado] = useState<Producto | null>(null);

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
      console.error('Error al cargar catálogo:', err);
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
    try {
      const nuevoEstado = !prod.activo;
      await catalogoApi.actualizarProducto(prod.id, { activo: nuevoEstado });
      setMensaje({
        tipo: 'ok',
        texto: `Producto '${prod.nombre}' ${nuevoEstado ? 'activado' : 'desactivado'} correctamente.`,
      });
      cargarDatos();
    } catch (err: any) {
      setMensaje({
        tipo: 'error',
        texto: err.response?.data?.message || 'Error al cambiar estado del producto.',
      });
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

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Boxes className="w-6 h-6 text-emerald-600" />
            Catálogo de Productos & Precios
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestión de unidades base, ingrediente activo, presentaciones comerciales y listas de precios
          </p>
        </div>

        {!esVendedor && (
          <button
            onClick={() => setModalNuevoProducto(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-2 shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" />
            Nuevo Producto
          </button>
        )}
      </div>

      {mensaje && (
        <div
          className={`p-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 ${
            mensaje.tipo === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {mensaje.tipo === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600" />
          )}
          <span>{mensaje.texto}</span>
        </div>
      )}

      {/* Filtros */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Buscar por código, nombre comercial o ingrediente activo..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
        </div>

        <div className="w-full sm:w-56">
          <select
            value={categoriaSeleccionada}
            onChange={(e) => setCategoriaSeleccionada(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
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
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap px-2">
            <input
              type="checkbox"
              checked={mostrarInactivos}
              onChange={(e) => setMostrarInactivos(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Mostrar inactivos
          </label>
        )}
      </div>

      {/* Tabla de Productos */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Categoría</th>
                <th className="px-4 py-3">Unidad Base</th>
                <th className="px-4 py-3">Precios (Listas)</th>
                <th className="px-4 py-3">Presentaciones</th>
                <th className="px-4 py-3">Estado</th>
                {!esVendedor && <th className="px-4 py-3 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Cargando catálogo...
                  </td>
                </tr>
              ) : productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No se encontraron productos coincidentes.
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
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          prod.activo
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {prod.activo ? 'Activo' : 'Inactivo'}
                      </span>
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
                          onClick={() => handleAlternarActivo(prod)}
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
    </div>
  );
};
