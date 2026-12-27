import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Warehouse,
  Plus,
  Pencil,
  Power,
  MapPin,
  Truck,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { almacenesApi, ubicacionesApi } from '../api/services';
import { normalizeHttpError } from '../lib/httpError';
import { useAuthStore } from '../store/authStore';
import { useWarehouseStore } from '../store/warehouseStore';
import type { Ubicacion } from '../types';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FormField,
  Modal,
  PageHeader,
  SearchInput,
  Skeleton,
} from '../components/ui';

export const Almacenes: React.FC = () => {
  const { usuario } = useAuthStore();
  const { setAlmacenes: syncHeaderAlmacenes } = useWarehouseStore();

  const esAdmin =
    usuario?.rol === 'ADMINISTRADOR_PROPIETARIO' ||
    usuario?.rol === 'ADMINISTRADOR_SECUNDARIO';
  const puedeCrear = esAdmin || usuario?.rol === 'OPERADOR_ALMACEN';

  const [ubicaciones, setUbicaciones] = useState<Ubicacion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<string>('TODOS');
  const [mostrarInactivos, setMostrarInactivos] = useState(false);

  const [modalCrear, setModalCrear] = useState(false);
  const [modalEditar, setModalEditar] = useState<Ubicacion | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<Ubicacion | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [formCrear, setFormCrear] = useState({
    tipo: 'ALMACEN' as 'ALMACEN' | 'ZONA',
    codigo: '',
    nombre: '',
    padre_id: '',
  });

  const [formEditar, setFormEditar] = useState({
    codigo: '',
    nombre: '',
    padre_id: '',
  });

  const cargarUbicaciones = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await almacenesApi.listar({ soloActivos: !mostrarInactivos });
      setUbicaciones(data || []);
    } catch (err) {
      setLoadError(
        normalizeHttpError(err, {
          fallbackMessage: 'No se pudo cargar el directorio de almacenes y zonas.',
        }).message,
      );
    } finally {
      setIsLoading(false);
    }
  }, [mostrarInactivos]);

  const refrescarSelectorGlobal = async () => {
    try {
      const activos = await ubicacionesApi.listar();
      syncHeaderAlmacenes(activos);
    } catch {
      // No bloquear flujo si falla el refresco secundario
    }
  };

  useEffect(() => {
    cargarUbicaciones();
  }, [cargarUbicaciones]);

  const almacenesPadre = useMemo(
    () => ubicaciones.filter((u) => u.tipo === 'ALMACEN' && u.activo),
    [ubicaciones],
  );

  const mapaNombres = useMemo(() => {
    const map = new Map<string, Ubicacion>();
    ubicaciones.forEach((u) => map.set(u.id, u));
    return map;
  }, [ubicaciones]);

  const filtrados = useMemo(() => {
    const q = busqueda.toLowerCase().trim();
    return ubicaciones.filter((u) => {
      if (filtroTipo !== 'TODOS' && u.tipo !== filtroTipo) return false;
      if (!q) return true;
      return (
        u.codigo.toLowerCase().includes(q) ||
        u.nombre.toLowerCase().includes(q)
      );
    });
  }, [ubicaciones, filtroTipo, busqueda]);

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (formCrear.tipo === 'ZONA' && !formCrear.padre_id) {
      setModalError('Debes seleccionar el almacén principal al que pertenece esta zona.');
      return;
    }

    setIsSubmitting(true);
    try {
      await almacenesApi.crear({
        tipo: formCrear.tipo,
        codigo: formCrear.codigo.trim().toUpperCase(),
        nombre: formCrear.nombre.trim(),
        padre_id: formCrear.tipo === 'ZONA' ? formCrear.padre_id : undefined,
      });
      toast.success(
        `${formCrear.tipo === 'ZONA' ? 'Zona interna' : 'Almacén'} '${formCrear.nombre.trim()}' registrado correctamente.`,
      );
      setModalCrear(false);
      setFormCrear({ tipo: 'ALMACEN', codigo: '', nombre: '', padre_id: '' });
      await cargarUbicaciones();
      await refrescarSelectorGlobal();
    } catch (err) {
      setModalError(
        normalizeHttpError(err, { fallbackMessage: 'No se pudo registrar la ubicación.' }).message,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const abrirEditar = (u: Ubicacion) => {
    setModalError(null);
    setModalEditar(u);
    setFormEditar({
      codigo: u.codigo,
      nombre: u.nombre,
      padre_id: u.padre_id || '',
    });
  };

  const handleGuardarEdicion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalEditar) return;
    setModalError(null);

    if (modalEditar.tipo === 'ZONA' && !formEditar.padre_id) {
      setModalError('Una zona interna debe mantener un almacén padre válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      await almacenesApi.actualizar(modalEditar.id, {
        codigo: formEditar.codigo.trim().toUpperCase(),
        nombre: formEditar.nombre.trim(),
        ...(modalEditar.tipo === 'ZONA' ? { padre_id: formEditar.padre_id } : {}),
      });
      toast.success(`Ubicación '${formEditar.nombre.trim()}' actualizada correctamente.`);
      setModalEditar(null);
      await cargarUbicaciones();
      await refrescarSelectorGlobal();
    } catch (err) {
      setModalError(
        normalizeHttpError(err, { fallbackMessage: 'No se pudo actualizar la ubicación.' }).message,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAlternarEstado = async (u: Ubicacion) => {
    setIsSubmitting(true);
    try {
      const nextState = !u.activo;
      await almacenesApi.actualizar(u.id, { activo: nextState });
      toast.success(
        `Ubicación '${u.nombre}' ${nextState ? 'activada' : 'desactivada'} correctamente (historial conservado).`,
      );
      setConfirmToggle(null);
      await cargarUbicaciones();
      await refrescarSelectorGlobal();
    } catch (err) {
      toast.error(
        normalizeHttpError(err, { fallbackMessage: 'No se pudo cambiar el estado.' }).message,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestión de Almacenes y Zonas"
        description="Registra depósitos principales, zonas internas y controla su vigencia sin perder movimientos históricos"
        icon={<Warehouse className="w-6 h-6" />}
        breadcrumbs={[{ label: 'Almacenes y Zonas' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={cargarUbicaciones}
              loading={isLoading}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Actualizar
            </Button>
            {puedeCrear && (
              <Button
                variant="primary"
                size="md"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setModalError(null);
                  setFormCrear({
                    tipo: 'ALMACEN',
                    codigo: '',
                    nombre: '',
                    padre_id: almacenesPadre[0]?.id || '',
                  });
                  setModalCrear(true);
                }}
              >
                Nuevo almacén / zona
              </Button>
            )}
          </div>
        }
      />

      {loadError && <ErrorState message={loadError} onRetry={cargarUbicaciones} />}

      {/* Barra de filtros */}
      <div className="bg-white p-4 rounded-card border border-[#E2E8F0] shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <SearchInput
          value={busqueda}
          onChange={setBusqueda}
          placeholder="Buscar por código o nombre de almacén..."
          ariaLabel="Buscar almacenes y zonas"
          className="flex-1"
        />

        <select
          aria-label="Filtrar por tipo de ubicación"
          value={filtroTipo}
          onChange={(e) => setFiltroTipo(e.target.value)}
          className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-[#CBD5E1] rounded-field bg-white text-[#0F172A]"
        >
          <option value="TODOS">Todos los tipos</option>
          <option value="ALMACEN">Almacenes principales</option>
          <option value="ZONA">Zonas internas</option>
          <option value="BODEGA_MOVIL">Bodegas móviles (Vehículos)</option>
        </select>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#475569] cursor-pointer select-none whitespace-nowrap px-2 min-h-[40px]">
          <input
            type="checkbox"
            checked={mostrarInactivos}
            onChange={(e) => setMostrarInactivos(e.target.checked)}
            className="rounded border-[#CBD5E1] text-[#166534] focus:ring-[#166534]"
          />
          Mostrar inactivos
        </label>
      </div>

      {/* Tabla de Almacenes y Zonas */}
      <div className="bg-white rounded-card border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F1F5F9] text-[#475569] font-bold uppercase tracking-wider text-[11px] border-b border-[#E2E8F0]">
              <tr>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3">Nombre</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Almacén Padre</th>
                <th className="px-4 py-3">Estado</th>
                {esAdmin && <th className="px-4 py-3 text-right">Acciones</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-[#0F172A]">
              {isLoading ? (
                <tr>
                  <td colSpan={esAdmin ? 6 : 5} className="p-5">
                    <Skeleton rows={4} className="h-6 w-full" />
                  </td>
                </tr>
              ) : filtrados.length === 0 ? (
                <tr>
                  <td colSpan={esAdmin ? 6 : 5} className="p-4">
                    <EmptyState
                      title="No se encontraron almacenes o zonas"
                      description="Ajusta los filtros o crea un nuevo almacén o zona interna."
                    />
                  </td>
                </tr>
              ) : (
                filtrados.map((u) => {
                  const padre = u.padre_id ? mapaNombres.get(u.padre_id) : null;
                  const esMovil = u.tipo === 'BODEGA_MOVIL';
                  return (
                    <tr
                      key={u.id}
                      className={`hover:bg-[#F8FAFC] ${!u.activo ? 'opacity-60 bg-[#F8FAFC]/60' : ''}`}
                    >
                      <td className="px-4 py-3 font-mono font-bold text-[#0F172A]">
                        {u.codigo}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#0F172A]">{u.nombre}</td>
                      <td className="px-4 py-3">
                        {u.tipo === 'ALMACEN' ? (
                          <Badge tone="primary" icon={<Warehouse className="w-3 h-3" />}>
                            Almacén
                          </Badge>
                        ) : u.tipo === 'ZONA' ? (
                          <Badge tone="info" icon={<MapPin className="w-3 h-3" />}>
                            Zona Interna
                          </Badge>
                        ) : (
                          <Badge tone="transfer" icon={<Truck className="w-3 h-3" />}>
                            Bodega Móvil
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#475569]">
                        {padre ? `[${padre.codigo}] ${padre.nombre}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge status={u.activo ? 'activo' : 'inactivo'} />
                      </td>
                      {esAdmin && (
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          {esMovil ? (
                            <span className="text-[11px] text-[#64748B] italic">
                              Gestionada en Distribución
                            </span>
                          ) : (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                leftIcon={<Pencil className="w-3 h-3" />}
                                onClick={() => abrirEditar(u)}
                              >
                                Editar
                              </Button>
                              <Button
                                variant={u.activo ? 'danger' : 'success'}
                                size="sm"
                                leftIcon={<Power className="w-3 h-3" />}
                                onClick={() =>
                                  u.activo ? setConfirmToggle(u) : handleAlternarEstado(u)
                                }
                              >
                                {u.activo ? 'Desactivar' : 'Activar'}
                              </Button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CREAR */}
      <Modal
        isOpen={modalCrear}
        onClose={() => !isSubmitting && setModalCrear(false)}
        title="Registrar Almacén o Zona Interna"
        subtitle="Los códigos se normalizan automáticamente a mayúsculas"
        size="md"
      >
        <form onSubmit={handleCrear} className="space-y-4">
          {modalError && <Alert variant="danger">{modalError}</Alert>}

          <FormField label="Tipo de ubicación" htmlFor="alm-tipo" required>
            <select
              id="alm-tipo"
              value={formCrear.tipo}
              onChange={(e) =>
                setFormCrear({ ...formCrear, tipo: e.target.value as 'ALMACEN' | 'ZONA' })
              }
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field bg-white"
            >
              <option value="ALMACEN">Almacén Principal / Depósito</option>
              <option value="ZONA">Zona Interna (dentro de un almacén)</option>
            </select>
          </FormField>

          {formCrear.tipo === 'ZONA' && (
            <FormField label="Almacén padre" htmlFor="alm-padre" required>
              <select
                id="alm-padre"
                required
                value={formCrear.padre_id}
                onChange={(e) => setFormCrear({ ...formCrear, padre_id: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field bg-white"
              >
                <option value="">Seleccione un almacén...</option>
                {almacenesPadre.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.codigo}] {a.nombre}
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <FormField
            label="Código único"
            htmlFor="alm-codigo"
            required
            hint="Ejemplo: ALM-SUR o ZONA-C"
          >
            <input
              id="alm-codigo"
              type="text"
              required
              maxLength={30}
              value={formCrear.codigo}
              onChange={(e) => setFormCrear({ ...formCrear, codigo: e.target.value })}
              placeholder="Ej. ALM-SUR"
              className="w-full min-h-[40px] px-3 py-2 text-sm font-mono uppercase border border-[#CBD5E1] rounded-field"
            />
          </FormField>

          <FormField label="Nombre descriptivo" htmlFor="alm-nombre" required>
            <input
              id="alm-nombre"
              type="text"
              required
              maxLength={100}
              value={formCrear.nombre}
              onChange={(e) => setFormCrear({ ...formCrear, nombre: e.target.value })}
              placeholder="Ej. Depósito Sur — Semillas y Sacos"
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button variant="outline" onClick={() => setModalCrear(false)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting} loadingText="Guardando...">
              Registrar
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL EDITAR */}
      <Modal
        isOpen={Boolean(modalEditar)}
        onClose={() => !isSubmitting && setModalEditar(null)}
        title={`Editar ${modalEditar?.tipo === 'ZONA' ? 'Zona Interna' : 'Almacén'}`}
        subtitle={modalEditar ? `Código actual: ${modalEditar.codigo}` : undefined}
        size="md"
      >
        <form onSubmit={handleGuardarEdicion} className="space-y-4">
          {modalError && <Alert variant="danger">{modalError}</Alert>}

          {modalEditar?.tipo === 'ZONA' && (
            <FormField label="Almacén padre" htmlFor="edit-alm-padre" required>
              <select
                id="edit-alm-padre"
                required
                value={formEditar.padre_id}
                onChange={(e) => setFormEditar({ ...formEditar, padre_id: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field bg-white"
              >
                <option value="">Seleccione un almacén...</option>
                {almacenesPadre.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.codigo}] {a.nombre}
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <FormField label="Código único" htmlFor="edit-alm-codigo" required>
            <input
              id="edit-alm-codigo"
              type="text"
              required
              maxLength={30}
              value={formEditar.codigo}
              onChange={(e) => setFormEditar({ ...formEditar, codigo: e.target.value })}
              className="w-full min-h-[40px] px-3 py-2 text-sm font-mono uppercase border border-[#CBD5E1] rounded-field"
            />
          </FormField>

          <FormField label="Nombre descriptivo" htmlFor="edit-alm-nombre" required>
            <input
              id="edit-alm-nombre"
              type="text"
              required
              maxLength={100}
              value={formEditar.nombre}
              onChange={(e) => setFormEditar({ ...formEditar, nombre: e.target.value })}
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
            <Button variant="outline" onClick={() => setModalEditar(null)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" loading={isSubmitting} loadingText="Guardando...">
              Guardar cambios
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmToggle)}
        onClose={() => setConfirmToggle(null)}
        onConfirm={() => confirmToggle && handleAlternarEstado(confirmToggle)}
        title="Desactivar almacén / zona"
        message={
          confirmToggle
            ? `¿Confirmas desactivar '${confirmToggle.nombre}'? Se conservará intacto todo su historial de movimientos y Kárdex.`
            : ''
        }
        confirmText="Sí, desactivar"
        isDestructive
        isLoading={isSubmitting}
      />
    </div>
  );
};
