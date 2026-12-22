import React, { useEffect, useState } from 'react';
import {
  Users,
  Plus,
  Search,
  X,
  Phone,
  MapPin,
  Pencil,
  Power,
} from 'lucide-react';
import { toast } from 'sonner';
import { clientesApi, catalogoApi } from '../api/services';
import { Pagination } from '../components/Pagination';
import { Cliente } from '../types';
import { useAuthStore } from '../store/authStore';

const POR_PAGINA = 15;

function validarDocumentoCliente(tipo: string, numero: string): string | null {
  const limpio = numero.trim();
  if (tipo === 'DNI' && !/^\d{8}$/.test(limpio)) {
    return 'El DNI debe tener exactamente 8 dígitos numéricos.';
  }
  if (tipo === 'RUC' && !/^\d{11}$/.test(limpio)) {
    return 'El RUC debe tener exactamente 11 dígitos numéricos.';
  }
  if (tipo === 'CE' && !/^[A-Za-z0-9]{6,12}$/.test(limpio)) {
    return 'El Carnet de Extranjería (CE) debe tener entre 6 y 12 caracteres alfanuméricos.';
  }
  return null;
}

export const Clientes: React.FC = () => {
  const usuario = useAuthStore((state) => state.usuario);
  const puedeCrearCliente =
    usuario?.rol === 'ADMINISTRADOR_PROPIETARIO' ||
    usuario?.rol === 'ADMINISTRADOR_SECUNDARIO' ||
    usuario?.rol === 'VENDEDOR';
  const puedeEditarCliente =
    usuario?.rol === 'ADMINISTRADOR_PROPIETARIO' ||
    usuario?.rol === 'ADMINISTRADOR_SECUNDARIO';

  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [listasPrecio, setListasPrecio] = useState<any[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [pagina, setPagina] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [modalAbierto, setModalAbierto] = useState(false);
  const [clienteEditando, setClienteEditando] = useState<Cliente | null>(null);
  const [formCliente, setFormCliente] = useState({
    tipo_documento: 'RUC',
    numero_documento: '',
    razon_social: '',
    direccion: '',
    telefono: '',
    email: '',
    lista_precio_id: '',
  });

  const cargarDatos = async () => {
    setIsLoading(true);
    try {
      const [clis, listas] = await Promise.all([
        clientesApi.listar(),
        catalogoApi.listarListasPrecio(),
      ]);
      setClientes(clis);
      setListasPrecio(listas);
      if (listas.length > 0 && !formCliente.lista_precio_id) {
        setFormCliente((prev) => ({ ...prev, lista_precio_id: listas[0].id }));
      }
    } catch (err) {
      console.error('Error al cargar clientes:', err);
      toast.error('No se pudo cargar el directorio de clientes.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    cargarDatos();
  }, []);

  const abrirModalCrear = () => {
    setClienteEditando(null);
    setFormCliente({
      tipo_documento: 'RUC',
      numero_documento: '',
      razon_social: '',
      direccion: '',
      telefono: '',
      email: '',
      lista_precio_id: listasPrecio[0]?.id || '',
    });
    setModalAbierto(true);
  };

  const abrirModalEditar = (c: Cliente) => {
    setClienteEditando(c);
    setFormCliente({
      tipo_documento: c.tipo_documento,
      numero_documento: c.numero_documento,
      razon_social: c.razon_social,
      direccion: c.direccion || '',
      telefono: c.telefono || '',
      email: c.email || '',
      lista_precio_id: c.lista_precio_id,
    });
    setModalAbierto(true);
  };

  const handleGuardarCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    const errorDoc = validarDocumentoCliente(
      formCliente.tipo_documento,
      formCliente.numero_documento,
    );
    if (errorDoc) {
      toast.error(errorDoc);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        tipo_documento: formCliente.tipo_documento,
        numero_documento: formCliente.numero_documento.trim(),
        razon_social: formCliente.razon_social.trim(),
        direccion: formCliente.direccion.trim() || null,
        telefono: formCliente.telefono.trim() || null,
        email: formCliente.email.trim() || null,
        lista_precio_id: formCliente.lista_precio_id,
      };

      if (clienteEditando) {
        await clientesApi.actualizar(clienteEditando.id, payload);
        toast.success('Cliente actualizado exitosamente.');
      } else {
        await clientesApi.crear(payload);
        toast.success('Cliente registrado exitosamente.');
      }

      setModalAbierto(false);
      setClienteEditando(null);
      await cargarDatos();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error al guardar cliente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAlternarEstado = async (c: Cliente) => {
    try {
      await clientesApi.actualizar(c.id, { activo: !c.activo });
      toast.success(
        c.activo
          ? `Cliente "${c.razon_social}" desactivado.`
          : `Cliente "${c.razon_social}" reactivado.`,
      );
      await cargarDatos();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo cambiar el estado del cliente.');
    }
  };

  const clientesFiltrados = clientes.filter(
    (c) =>
      c.razon_social.toLowerCase().includes(busqueda.toLowerCase()) ||
      c.numero_documento.toLowerCase().includes(busqueda.toLowerCase()) ||
      (c.telefono || '').toLowerCase().includes(busqueda.toLowerCase()),
  );

  const clientesPaginados = clientesFiltrados.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Users className="w-6 h-6 text-emerald-600" />
            Directorio de Clientes
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Registro, edición y asignación de lista de precios (Mayorista o Minorista)
          </p>
        </div>

        {puedeCrearCliente && (
          <button
            onClick={abrirModalCrear}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs flex items-center gap-2 shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" />
            Nuevo Cliente
          </button>
        )}
      </div>

      {/* Búsqueda */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
        <Search className="w-4 h-4 text-slate-400" />
        <input
          type="text"
          placeholder="Buscar por RUC/DNI, Razón Social o teléfono..."
          value={busqueda}
          onChange={(e) => {
            setBusqueda(e.target.value);
            setPagina(1);
          }}
          className="w-full text-xs text-slate-800 focus:outline-none"
        />
      </div>

      {/* Tabla de Clientes */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3">Documento</th>
                <th className="px-4 py-3">Razón Social / Nombre</th>
                <th className="px-4 py-3">Lista de Precios</th>
                <th className="px-4 py-3">Contacto</th>
                <th className="px-4 py-3">Dirección</th>
                <th className="px-4 py-3 text-center">Estado</th>
                {puedeEditarCliente && <th className="px-4 py-3 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                <tr>
                  <td colSpan={puedeEditarCliente ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                    Cargando clientes...
                  </td>
                </tr>
              ) : clientesPaginados.length === 0 ? (
                <tr>
                  <td colSpan={puedeEditarCliente ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                    No se encontraron clientes registrados.
                  </td>
                </tr>
              ) : (
                clientesPaginados.map((c) => (
                  <tr key={c.id} className={`hover:bg-slate-50 ${!c.activo ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <span className="text-[10px] text-slate-400 block font-sans">
                        {c.tipo_documento}
                      </span>
                      {c.numero_documento}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {c.razon_social}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          c.lista_precio?.codigo === 'MAYORISTA'
                            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {c.lista_precio?.nombre || 'General'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {c.telefono ? (
                        <div className="flex items-center gap-1 font-mono">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {c.telefono}
                        </div>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                      {c.direccion ? (
                        <div className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                          <span className="truncate">{c.direccion}</span>
                        </div>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.activo
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {c.activo ? 'ACTIVO' : 'INACTIVO'}
                      </span>
                    </td>
                    {puedeEditarCliente && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => abrirModalEditar(c)}
                            title="Editar cliente"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAlternarEstado(c)}
                            title={c.activo ? 'Desactivar cliente' : 'Reactivar cliente'}
                            className={`p-1.5 rounded-lg border ${
                              c.activo
                                ? 'border-rose-200 text-rose-600 hover:bg-rose-50'
                                : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
          totalRegistros={clientesFiltrados.length}
          porPagina={POR_PAGINA}
          onCambiarPagina={setPagina}
        />
      </div>

      {/* MODAL: Crear / Editar Cliente */}
      {modalAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full border border-slate-200 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="font-bold text-slate-800 text-sm">
                {clienteEditando ? 'Editar Cliente' : 'Registrar Nuevo Cliente'}
              </h3>
              <button
                type="button"
                aria-label="Cerrar modal"
                onClick={() => setModalAbierto(false)}
              >
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleGuardarCliente} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Tipo Doc *
                  </label>
                  <select
                    value={formCliente.tipo_documento}
                    onChange={(e) =>
                      setFormCliente({ ...formCliente, tipo_documento: e.target.value })
                    }
                    className="w-full p-2 border border-slate-300 rounded bg-white font-bold"
                  >
                    <option value="RUC">RUC (11)</option>
                    <option value="DNI">DNI (8)</option>
                    <option value="CE">CE</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-slate-700 font-semibold mb-1">
                    Número de Documento *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={formCliente.tipo_documento === 'DNI' ? 8 : formCliente.tipo_documento === 'RUC' ? 11 : 12}
                    placeholder={formCliente.tipo_documento === 'DNI' ? '8 dígitos' : '11 dígitos'}
                    value={formCliente.numero_documento}
                    onChange={(e) =>
                      setFormCliente({ ...formCliente, numero_documento: e.target.value })
                    }
                    className="w-full p-2 border border-slate-300 rounded font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Razón Social / Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Agrícola San Isidro SAC"
                  value={formCliente.razon_social}
                  onChange={(e) =>
                    setFormCliente({ ...formCliente, razon_social: e.target.value })
                  }
                  className="w-full p-2 border border-slate-300 rounded font-semibold"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Lista de Precios Asignada *
                </label>
                <select
                  required
                  value={formCliente.lista_precio_id}
                  onChange={(e) =>
                    setFormCliente({ ...formCliente, lista_precio_id: e.target.value })
                  }
                  className="w-full p-2 border border-slate-300 rounded bg-white font-semibold text-emerald-800"
                >
                  {listasPrecio.map((lp) => (
                    <option key={lp.id} value={lp.id}>
                      {lp.nombre} ({lp.codigo})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Determina automáticamente los precios que se aplicarán en sus proformas.
                </span>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Dirección
                </label>
                <input
                  type="text"
                  placeholder="ej. Carretera Panamericana Sur Km 230"
                  value={formCliente.direccion}
                  onChange={(e) =>
                    setFormCliente({ ...formCliente, direccion: e.target.value })
                  }
                  className="w-full p-2 border border-slate-300 rounded"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Teléfono
                  </label>
                  <input
                    type="text"
                    placeholder="ej. 956123456"
                    value={formCliente.telefono}
                    onChange={(e) =>
                      setFormCliente({ ...formCliente, telefono: e.target.value })
                    }
                    className="w-full p-2 border border-slate-300 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Correo Electrónico
                  </label>
                  <input
                    type="email"
                    placeholder="contacto@empresa.pe"
                    value={formCliente.email}
                    onChange={(e) =>
                      setFormCliente({ ...formCliente, email: e.target.value })
                    }
                    className="w-full p-2 border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalAbierto(false)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded shadow"
                >
                  {isSubmitting
                    ? 'Guardando...'
                    : clienteEditando
                      ? 'Actualizar Cliente'
                      : 'Guardar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
