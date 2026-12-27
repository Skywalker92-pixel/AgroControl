import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  PlusCircle,
  MinusCircle,
  Truck,
  Scale,
  History,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { toast } from 'sonner';
import { useWarehouseStore } from '../store/warehouseStore';
import { catalogoApi, inventarioApi, stockApi } from '../api/services';
import { isRequestCanceled, normalizeHttpError } from '../lib/httpError';
import { Producto } from '../types';
import { QuantityInput } from '../components/QuantityInput';
import { ConfirmModal } from '../components/ConfirmModal';
import { Alert, Button, PageHeader, Stepper, Tooltip } from '../components/ui';

export const Movimientos: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { almacenActivo, almacenes } = useWarehouseStore();
  const opParam = searchParams.get('op');
  const initialOp =
    opParam === 'salida' || opParam === 'traslado' || opParam === 'ajuste'
      ? opParam
      : 'ingreso';
  const [tipoOperacion, setTipoOperacion] = useState<'ingreso' | 'salida' | 'traslado' | 'ajuste'>(
    initialOp,
  );

  const [productos, setProductos] = useState<Producto[]>([]);
  const [productoId, setProductoId] = useState('');
  const [selectedProducto, setSelectedProducto] = useState<Producto | null>(null);

  // Cantidades asistidas
  const [selectedPresentacionId, setSelectedPresentacionId] = useState<string | undefined>();
  const [cantidadPresentacion, setCantidadPresentacion] = useState<number>(0);
  const [unidadesSueltas, setUnidadesSueltas] = useState<number>(0);
  const [costoUnitario, setCostoUnitario] = useState<string>('');
  const [motivo, setMotivo] = useState<string>('');
  const [documentoTipo, setDocumentoTipo] = useState<string>('FACTURA_COMPRA');
  const [documentoTipoSalida, setDocumentoTipoSalida] = useState<string>('SALIDA_MANUAL');

  // Para Traslados y Salidas (saldo completo origen + destino)
  const [origenId, setOrigenId] = useState<string>('');
  const [destinoId, setDestinoId] = useState<string>('');
  const [saldoOrigen, setSaldoOrigen] = useState<{
    fisica: number;
    reservada: number;
    disponible: number;
  } | null>(null);
  const [saldoDestino, setSaldoDestino] = useState<{
    fisica: number;
    reservada: number;
    disponible: number;
  } | null>(null);
  const [disponibleOrigen, setDisponibleOrigen] = useState<number | undefined>();
  const [stockConsultaEstado, setStockConsultaEstado] = useState<
    'idle' | 'loading' | 'available' | 'empty' | 'error'
  >('idle');
  const consultaSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const destinoAbortRef = useRef<AbortController | null>(null);
  const [ultimaOperacionOk, setUltimaOperacionOk] = useState<{
    productoId: string;
    mensaje: string;
  } | null>(null);

  // Para Ajustes
  const [diferenciaBase, setDiferenciaBase] = useState<number>(0);

  // Historial de Traslados
  const [trasladosRecientes, setTrasladosRecientes] = useState<any[]>([]);
  const [isLoadingTraslados, setIsLoadingTraslados] = useState(false);

  // Estados de control
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const cargarHistorialTraslados = async () => {
    setIsLoadingTraslados(true);
    try {
      const res = await inventarioApi.listarTraslados({ limit: 15 });
      setTrasladosRecientes(res?.items || []);
    } catch (err) {
      console.error('Error al cargar historial de traslados:', err);
    } finally {
      setIsLoadingTraslados(false);
    }
  };

  useEffect(() => {
    catalogoApi.listarProductos().then(setProductos).catch(console.error);
    cargarHistorialTraslados();
    if (almacenActivo) {
      setOrigenId(almacenActivo.id);
    }
  }, [almacenActivo]);

  useEffect(() => {
    const prod = productos.find((p) => p.id === productoId) || null;
    setSelectedProducto(prod);
    setSelectedPresentacionId(undefined);
    setCantidadPresentacion(0);
    setUnidadesSueltas(0);
  }, [productoId, productos]);

  const consultarDisponibilidadActual = useCallback((ubicId: string, prodId: string) => {
    abortControllerRef.current?.abort();
    const reqId = ++consultaSeqRef.current;

    if (!prodId || !ubicId) {
      abortControllerRef.current = null;
      setDisponibleOrigen(undefined);
      setSaldoOrigen(null);
      setStockConsultaEstado('idle');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStockConsultaEstado('loading');
    setDisponibleOrigen(undefined);
    setSaldoOrigen(null);

    stockApi
      .consultar(ubicId, prodId, controller.signal)
      .then((data) => {
        if (reqId !== consultaSeqRef.current) return;
        const item = data[0];
        const fisica = item ? Number(item.cantidad_fisica) : 0;
        const reservada = item ? Number(item.cantidad_reservada) : 0;
        const disponible = item ? Number(item.cantidad_disponible) : 0;
        setSaldoOrigen({ fisica, reservada, disponible });
        setDisponibleOrigen(disponible);
        setStockConsultaEstado(disponible > 0 ? 'available' : 'empty');
      })
      .catch((err) => {
        if (isRequestCanceled(err) || reqId !== consultaSeqRef.current) return;
        setSaldoOrigen(null);
        setDisponibleOrigen(undefined);
        setStockConsultaEstado('error');
      });
  }, []);

  useEffect(() => {
    consultarDisponibilidadActual(origenId, productoId);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [productoId, origenId, consultarDisponibilidadActual]);

  useEffect(() => {
    destinoAbortRef.current?.abort();
    if (tipoOperacion !== 'traslado' || !destinoId || !productoId) {
      setSaldoDestino(null);
      return;
    }
    const controller = new AbortController();
    destinoAbortRef.current = controller;
    stockApi
      .consultar(destinoId, productoId, controller.signal)
      .then((data) => {
        const item = data[0];
        setSaldoDestino({
          fisica: item ? Number(item.cantidad_fisica) : 0,
          reservada: item ? Number(item.cantidad_reservada) : 0,
          disponible: item ? Number(item.cantidad_disponible) : 0,
        });
      })
      .catch((err) => {
        if (!isRequestCanceled(err)) setSaldoDestino(null);
      });
    return () => controller.abort();
  }, [tipoOperacion, destinoId, productoId]);

  const factor =
    selectedProducto?.presentacion?.find((p) => p.id === selectedPresentacionId)?.factor || 1;
  const totalBase = Number((cantidadPresentacion * Number(factor) + unidadesSueltas).toFixed(3));

  const handleAbrirConfirmacion = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!productoId) {
      setFeedback({ tipo: 'error', texto: 'Seleccione un producto.' });
      return;
    }

    if (!origenId) {
      setFeedback({ tipo: 'error', texto: 'Seleccione un almacén válido.' });
      return;
    }

    if (tipoOperacion === 'ingreso') {
      if (totalBase <= 0) {
        setFeedback({ tipo: 'error', texto: 'La cantidad a ingresar debe ser mayor a cero.' });
        return;
      }
    } else if (tipoOperacion === 'salida') {
      if (totalBase <= 0) {
        setFeedback({ tipo: 'error', texto: 'La cantidad a retirar debe ser mayor a cero.' });
        return;
      }
      if (!motivo || motivo.trim().length < 3) {
        setFeedback({
          tipo: 'error',
          texto: 'El motivo de la salida es obligatorio (mínimo 3 caracteres).',
        });
        return;
      }
      if (
        (stockConsultaEstado === 'available' || stockConsultaEstado === 'empty') &&
        disponibleOrigen !== undefined &&
        totalBase > disponibleOrigen
      ) {
        setFeedback({
          tipo: 'error',
          texto: `Stock insuficiente en almacén. Solicitaste ${totalBase} y hay ${disponibleOrigen} disponibles.`,
        });
        return;
      }
    } else if (tipoOperacion === 'traslado') {
      if (origenId === destinoId) {
        setFeedback({
          tipo: 'error',
          texto: 'El almacén de origen y destino no pueden ser el mismo.',
        });
        return;
      }
      if (!destinoId) {
        setFeedback({ tipo: 'error', texto: 'Seleccione un almacén de destino.' });
        return;
      }
      if (totalBase <= 0) {
        setFeedback({ tipo: 'error', texto: 'La cantidad a trasladar debe ser mayor a cero.' });
        return;
      }
      if (!motivo || motivo.trim().length < 3) {
        setFeedback({
          tipo: 'error',
          texto: 'El motivo del traslado es obligatorio (mínimo 3 caracteres).',
        });
        return;
      }
      if (
        (stockConsultaEstado === 'available' || stockConsultaEstado === 'empty') &&
        disponibleOrigen !== undefined &&
        totalBase > disponibleOrigen
      ) {
        setFeedback({
          tipo: 'error',
          texto: `Stock insuficiente en origen. Solicitaste ${totalBase} y hay ${disponibleOrigen} disponibles.`,
        });
        return;
      }
    } else if (tipoOperacion === 'ajuste') {
      if (diferenciaBase === 0) {
        setFeedback({ tipo: 'error', texto: 'La diferencia de ajuste no puede ser 0.' });
        return;
      }
      if (!motivo || motivo.trim().length < 3) {
        setFeedback({
          tipo: 'error',
          texto: 'El motivo del ajuste físico es estrictamente obligatorio.',
        });
        return;
      }
    }

    setIsModalOpen(true);
  };

  const handleEjecutarOperacion = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFeedback(null);

    try {
      if (tipoOperacion === 'ingreso') {
        const res = await inventarioApi.ingreso({
          producto_id: productoId,
          ubicacion_id: origenId,
          cantidad_base: totalBase,
          costo_unitario: costoUnitario ? parseFloat(costoUnitario) : undefined,
          documento_tipo: documentoTipo,
          motivo: motivo.trim() || undefined,
        });
        const msg = `Ingreso registrado. Nuevo saldo físico: ${res.saldo?.cantidad_fisica} unidades base.`;
        setFeedback({ tipo: 'ok', texto: msg });
        toast.success(msg);
      } else if (tipoOperacion === 'salida') {
        const res = await inventarioApi.salida({
          producto_id: productoId,
          ubicacion_id: origenId,
          cantidad_base: totalBase,
          documento_tipo: documentoTipoSalida,
          motivo: motivo.trim(),
        });
        const msg = `Salida registrada. Nuevo saldo físico: ${res.saldo?.cantidad_fisica} unidades base.`;
        setFeedback({ tipo: 'ok', texto: msg });
        toast.success(msg);
      } else if (tipoOperacion === 'traslado') {
        const res = await inventarioApi.traslado({
          producto_id: productoId,
          origen_id: origenId,
          destino_id: destinoId,
          cantidad_base: totalBase,
          motivo: motivo.trim(),
        });
        const msg = `Traslado ejecutado. Origen: ${res.origen?.cantidad_fisica} | Destino: ${res.destino?.cantidad_fisica}.`;
        setFeedback({ tipo: 'ok', texto: msg });
        toast.success(msg);
        cargarHistorialTraslados();
      } else if (tipoOperacion === 'ajuste') {
        const res = await inventarioApi.ajuste({
          producto_id: productoId,
          ubicacion_id: origenId,
          diferencia_base: diferenciaBase,
          motivo: motivo.trim(),
        });
        const msg = `Ajuste registrado. Saldo corregido a: ${res.saldo?.cantidad_fisica} unidades base.`;
        setFeedback({ tipo: 'ok', texto: msg });
        toast.success(msg);
      }

      setUltimaOperacionOk({
        productoId,
        mensaje:
          tipoOperacion === 'ingreso'
            ? 'Ingreso registrado correctamente.'
            : tipoOperacion === 'salida'
            ? 'Salida registrada correctamente.'
            : tipoOperacion === 'traslado'
            ? 'Traslado ejecutado correctamente.'
            : 'Ajuste físico registrado correctamente.',
      });
      consultarDisponibilidadActual(origenId, productoId);
      setCantidadPresentacion(0);
      setUnidadesSueltas(0);
      setDiferenciaBase(0);
      setMotivo('');
      setCostoUnitario('');
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Error al ejecutar operación:', err);
      const normalized = normalizeHttpError(err, { isWriteOperation: true });
      setFeedback({ tipo: 'error', texto: normalized.message });
      toast.error(normalized.message);
      consultarDisponibilidadActual(origenId, productoId);
      setIsModalOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatearFecha = (fechaStr: string) => {
    try {
      return new Date(fechaStr).toLocaleDateString('es-PE', {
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

  const deltaMovimiento =
    tipoOperacion === 'ingreso'
      ? totalBase
      : tipoOperacion === 'ajuste'
      ? diferenciaBase
      : -totalBase;

  const pasoActual = !productoId
    ? 0
    : (tipoOperacion === 'ajuste' ? diferenciaBase === 0 : totalBase <= 0)
    ? 1
    : 2;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <PageHeader
        title="Movimientos de Inventario"
        description="Registro guiado de entradas, salidas, traslados entre almacenes y ajustes físicos con vista previa"
        icon={<ArrowLeftRight className="w-6 h-6" />}
        breadcrumbs={[{ label: 'Movimientos' }]}
      />

      <Stepper
        currentIndex={pasoActual}
        steps={[
          { id: 'op', label: 'Operación y producto', description: 'Tipo y ubicación' },
          { id: 'qty', label: 'Cantidad y detalle', description: 'Presentación o motivo' },
          { id: 'rev', label: 'Vista previa', description: 'Confirmación segura' },
        ]}
      />

      {feedback && (
        <Alert
          variant={feedback.tipo === 'ok' ? 'success' : 'danger'}
          onClose={() => setFeedback(null)}
        >
          {feedback.texto}
        </Alert>
      )}

      {ultimaOperacionOk && (
        <div className="p-4 rounded-card bg-[#F8FAFC] border border-[#BBF7D0] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#14532D]">
            {ultimaOperacionOk.mensaje} ¿Qué deseas hacer ahora?
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/stock?tab=kardex&producto=${ultimaOperacionOk.productoId}`}
              className="px-3 py-1.5 rounded-btn bg-white border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
            >
              Ver Kárdex
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setUltimaOperacionOk(null);
                setFeedback(null);
                setProductoId('');
              }}
            >
              Registrar otro movimiento
            </Button>
            <Link
              to="/stock"
              className="px-3 py-1.5 rounded-btn bg-[#166534] text-xs font-semibold text-white hover:bg-[#14532D]"
            >
              Regresar al inventario
            </Link>
          </div>
        </div>
      )}

      {/* Selector Semántico de 4 Tipos de Movimiento */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setTipoOperacion('ingreso');
            setFeedback(null);
          }}
          className={`p-4 rounded-card border text-left flex flex-col gap-1 transition-all ${
            tipoOperacion === 'ingreso'
              ? 'border-[#166534] bg-[#DCFCE7]/50 shadow-sm text-[#14532D] ring-1 ring-[#166534]'
              : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A]'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <PlusCircle className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            Ingreso (Compra)
          </div>
          <span className="text-xs text-[#475569]">Agrega productos al almacén</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTipoOperacion('salida');
            setFeedback(null);
          }}
          className={`p-4 rounded-card border text-left flex flex-col gap-1 transition-all ${
            tipoOperacion === 'salida'
              ? 'border-[#1D4ED8] bg-[#DBEAFE]/50 shadow-sm text-[#1E3A8A] ring-1 ring-[#1D4ED8]'
              : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A]'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <MinusCircle className="w-4 h-4 text-[#1D4ED8]" aria-hidden="true" />
            Salida de Almacén
          </div>
          <span className="text-xs text-[#475569]">Retira productos del almacén</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTipoOperacion('traslado');
            setFeedback(null);
          }}
          className={`p-4 rounded-card border text-left flex flex-col gap-1 transition-all ${
            tipoOperacion === 'traslado'
              ? 'border-[#6D28D9] bg-[#EDE9FE]/60 shadow-sm text-[#4C1D95] ring-1 ring-[#6D28D9]'
              : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A]'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Truck className="w-4 h-4 text-[#6D28D9]" aria-hidden="true" />
            Traslado Físico
          </div>
          <span className="text-xs text-[#475569]">Mueve productos entre almacenes</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTipoOperacion('ajuste');
            setFeedback(null);
          }}
          className={`p-4 rounded-card border text-left flex flex-col gap-1 transition-all ${
            tipoOperacion === 'ajuste'
              ? 'border-[#C2410C] bg-[#FFEDD5]/60 shadow-sm text-[#7C2D12] ring-1 ring-[#C2410C]'
              : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-[#0F172A]'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Scale className="w-4 h-4 text-[#C2410C]" aria-hidden="true" />
            Ajuste de Inventario
          </div>
          <span className="text-xs text-[#475569]">Corrige diferencias del inventario</span>
        </button>
      </div>

      {/* Formulario Principal */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <form onSubmit={handleAbrirConfirmacion} className="space-y-5">
          {/* Selección de Producto */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
              Producto a Movilizar *
            </label>
            <select
              required
              value={productoId}
              onChange={(e) => setProductoId(e.target.value)}
              className="w-full p-2.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="">Seleccione producto...</option>
              {productos.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.codigo_interno}] {p.nombre} ({p.unidad_base})
                </option>
              ))}
            </select>
          </div>

          {/* Selección de Almacén Origen y Destino */}
          {tipoOperacion === 'traslado' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Almacén de Origen (Descuenta) *
                </label>
                <select
                  required
                  value={origenId}
                  onChange={(e) => setOrigenId(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Seleccione origen...</option>
                  {almacenes.map((a) => (
                    <option key={a.id} value={a.id}>
                      [{a.codigo}] {a.nombre}
                    </option>
                  ))}
                </select>
                {disponibleOrigen !== undefined && (
                  <span className="text-[11px] text-slate-500 mt-1 block">
                    Stock disponible en origen:{' '}
                    <strong className="text-slate-800 font-mono">
                      {disponibleOrigen} {selectedProducto?.unidad_base || 'unidades'}
                    </strong>
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Almacén de Destino (Incrementa) *
                </label>
                <select
                  required
                  value={destinoId}
                  onChange={(e) => setDestinoId(e.target.value)}
                  className="w-full p-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Seleccione destino...</option>
                  {almacenes
                    .filter((a) => a.id !== origenId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        [{a.codigo}] {a.nombre}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Almacén donde se Ejecuta la Operación *
              </label>
              <select
                required
                value={origenId}
                onChange={(e) => setOrigenId(e.target.value)}
                className="w-full p-2.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Seleccione almacén...</option>
                {almacenes.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.codigo}] {a.nombre}
                  </option>
                ))}
              </select>
              {(tipoOperacion === 'salida' || tipoOperacion === 'ajuste') && productoId && origenId && (
                <div className="text-[11px] mt-1">
                  {stockConsultaEstado === 'loading' ? (
                    <span className="text-slate-500">Consultando disponibilidad...</span>
                  ) : stockConsultaEstado === 'error' ? (
                    <span className="text-rose-700 font-semibold inline-flex items-center gap-2">
                      No se pudo consultar el stock
                      <button
                        type="button"
                        onClick={() => consultarDisponibilidadActual(origenId, productoId)}
                        className="underline hover:text-rose-900"
                      >
                        Reintentar
                      </button>
                    </span>
                  ) : stockConsultaEstado === 'empty' ? (
                    <span className="text-rose-700 font-semibold">
                      Stock agotado en este almacén (0 {selectedProducto?.unidad_base || 'unidades'})
                    </span>
                  ) : stockConsultaEstado === 'available' && disponibleOrigen !== undefined ? (
                    <span className="text-slate-500">
                      Stock disponible actual:{' '}
                      <strong className="text-emerald-800 font-mono">
                        {disponibleOrigen} {selectedProducto?.unidad_base || 'unidades'}
                      </strong>
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Captura de Cantidades (Cajas + Sueltas) */}
          {tipoOperacion !== 'ajuste' && (
            <QuantityInput
              presentaciones={selectedProducto?.presentacion || []}
              selectedPresentacionId={selectedPresentacionId}
              onSelectPresentacion={setSelectedPresentacionId}
              cantidadPresentacion={cantidadPresentacion}
              onChangeCantidadPresentacion={setCantidadPresentacion}
              unidadesSueltas={unidadesSueltas}
              onChangeUnidadesSueltas={setUnidadesSueltas}
              unidadBase={selectedProducto?.unidad_base || 'unidad'}
              stockDisponible={
                tipoOperacion === 'traslado' || tipoOperacion === 'salida'
                  ? disponibleOrigen
                  : undefined
              }
            />
          )}

          {/* Formulario específico para Ajustes */}
          {tipoOperacion === 'ajuste' && (
            <div className="bg-amber-50/60 p-4 rounded-xl border border-amber-200 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Scale className="w-4 h-4 text-amber-700" aria-hidden="true" />
                Diferencia Compensatoria a Registrar
              </div>
              <p className="text-[11px] text-amber-800 leading-tight">
                Ingrese valor positivo si el conteo físico supera el saldo del sistema (+X).
                Ingrese valor negativo si hay un faltante (-X).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Diferencia en {selectedProducto?.unidad_base || 'unidades base'} (+ / -) *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="ej. -5 o +10"
                  value={diferenciaBase || ''}
                  onChange={(e) => setDiferenciaBase(parseFloat(e.target.value) || 0)}
                  className="w-full p-2 text-sm font-mono font-bold border border-slate-300 rounded-lg text-slate-900 bg-white"
                />
              </div>
            </div>
          )}

          {/* Metadatos Adicionales */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {tipoOperacion === 'ingreso' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Costo Unitario (S/ por {selectedProducto?.unidad_base || 'unidad'})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Opcional"
                    value={costoUnitario}
                    onChange={(e) => setCostoUnitario(e.target.value)}
                    className="w-full p-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Documento de Referencia
                  </label>
                  <select
                    value={documentoTipo}
                    onChange={(e) => setDocumentoTipo(e.target.value)}
                    className="w-full p-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="FACTURA_COMPRA">Factura de Compra</option>
                    <option value="GUIA_REMISION">Guía de Remisión Proveedor</option>
                    <option value="INGRESO_MANUAL">Ingreso Manual / Conteo</option>
                  </select>
                </div>
              </>
            )}

            {tipoOperacion === 'salida' && (
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tipo de Documento / Concepto de Salida
                </label>
                <select
                  value={documentoTipoSalida}
                  onChange={(e) => setDocumentoTipoSalida(e.target.value)}
                  className="w-full p-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="SALIDA_MANUAL">Salida Manual Autorizada</option>
                  <option value="MERMA_VENCIMIENTO">Baja por Merma / Vencimiento / Rotura</option>
                  <option value="CONSUMO_INTERNO">Uso o Consumo Interno</option>
                </select>
              </div>
            )}

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Motivo / Justificación {tipoOperacion !== 'ingreso' ? '*' : '(Opcional)'}
              </label>
              <input
                type="text"
                required={tipoOperacion !== 'ingreso'}
                placeholder={
                  tipoOperacion === 'traslado'
                    ? 'ej. Reabastecimiento por falta de espacio en almacén principal'
                    : tipoOperacion === 'salida'
                    ? 'ej. Baja de 2 botellas dañadas en descarga o retiro autorizado'
                    : tipoOperacion === 'ajuste'
                    ? 'ej. Ajuste físico por conteo semanal'
                    : 'ej. Recepción de compra a proveedor'
                }
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                className="w-full p-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Vista Previa de Impacto en Stock (Estimación previa a confirmación del servidor) */}
          {selectedProducto && origenId && (
            <div className="rounded-card border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-[#166534]" aria-hidden="true" />
                  Vista previa de impacto en inventario
                  <Tooltip
                    label="Sobre la vista previa"
                    content="Valores estimados en base a tu selección actual. El servidor calcula y confirma el saldo definitivo al guardar."
                  />
                </h3>
                <span className="text-[11px] font-medium text-[#64748B]">
                  Estimación previa
                </span>
              </div>

              {stockConsultaEstado === 'loading' ? (
                <p className="text-xs text-[#64748B]">Consultando saldos actuales...</p>
              ) : stockConsultaEstado === 'error' ? (
                <p className="text-xs text-[#B91C1C] font-medium">
                  No se pudo obtener el saldo actual para calcular la estimación.
                </p>
              ) : saldoOrigen ? (
                <div
                  className={`grid grid-cols-1 ${
                    tipoOperacion === 'traslado' && destinoId ? 'md:grid-cols-2' : ''
                  } gap-3 text-xs`}
                >
                  <div className="p-3 rounded-btn bg-white border border-[#E2E8F0] space-y-1.5">
                    <p className="font-bold text-[#0F172A]">
                      {tipoOperacion === 'traslado' ? 'Almacén origen' : 'Almacén seleccionado'}
                    </p>
                    <div className="grid grid-cols-2 gap-1 text-[#475569] font-mono">
                      <span>Stock físico actual:</span>
                      <span className="text-right font-semibold text-[#0F172A]">
                        {saldoOrigen.fisica.toFixed(3)} {selectedProducto.unidad_base}
                      </span>
                      <span>Stock reservado:</span>
                      <span className="text-right">{saldoOrigen.reservada.toFixed(3)}</span>
                      <span>Stock disponible:</span>
                      <span className="text-right">{saldoOrigen.disponible.toFixed(3)}</span>
                      <span>Movimiento:</span>
                      <span
                        className={`text-right font-bold ${
                          deltaMovimiento >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {deltaMovimiento >= 0 ? `+${deltaMovimiento}` : deltaMovimiento}
                      </span>
                      <span className="font-bold text-[#0F172A] pt-1 border-t border-[#E2E8F0]">
                        Stock estimado:
                      </span>
                      <span className="text-right font-bold text-[#166534] pt-1 border-t border-[#E2E8F0]">
                        {(saldoOrigen.fisica + deltaMovimiento).toFixed(3)}{' '}
                        {selectedProducto.unidad_base}
                      </span>
                    </div>
                    {tipoOperacion === 'ingreso' && costoUnitario && Number(costoUnitario) >= 0 && (
                      <div className="pt-1.5 border-t border-[#E2E8F0] flex justify-between text-[#475569] font-mono">
                        <span>Importe estimado (S/ {Number(costoUnitario).toFixed(2)} c/u):</span>
                        <strong className="text-[#0F172A]">
                          S/ {(totalBase * Number(costoUnitario)).toFixed(2)}
                        </strong>
                      </div>
                    )}
                  </div>

                  {tipoOperacion === 'traslado' && destinoId && (
                    <div className="p-3 rounded-btn bg-white border border-[#DDD6FE] space-y-1.5">
                      <p className="font-bold text-[#4C1D95]">Almacén destino</p>
                      <div className="grid grid-cols-2 gap-1 text-[#475569] font-mono">
                        <span>Stock físico actual:</span>
                        <span className="text-right font-semibold text-[#0F172A]">
                          {(saldoDestino?.fisica ?? 0).toFixed(3)} {selectedProducto.unidad_base}
                        </span>
                        <span>Transferencia:</span>
                        <span className="text-right font-bold text-[#15803D]">+{totalBase}</span>
                        <span className="font-bold text-[#0F172A] pt-1 border-t border-[#E2E8F0]">
                          Stock estimado:
                        </span>
                        <span className="text-right font-bold text-[#6D28D9] pt-1 border-t border-[#E2E8F0]">
                          {((saldoDestino?.fisica ?? 0) + totalBase).toFixed(3)}{' '}
                          {selectedProducto.unidad_base}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 flex justify-end">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={isSubmitting}
              loadingText="Procesando..."
            >
              Continuar y Confirmar Operación
            </Button>
          </div>
        </form>
      </div>

      {/* Historial Reciente de Traslados Físicos */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Historial de Traslados entre Almacenes
            </h2>
          </div>
          <button
            type="button"
            onClick={cargarHistorialTraslados}
            disabled={isLoadingTraslados}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTraslados ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Producto</th>
                <th className="px-4 py-3">Origen → Destino</th>
                <th className="px-4 py-3 text-right">Cantidad</th>
                <th className="px-4 py-3 text-right">Costo Unit.</th>
                <th className="px-4 py-3">Motivo</th>
                <th className="px-4 py-3">Usuario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoadingTraslados ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    Cargando historial de traslados...
                  </td>
                </tr>
              ) : trasladosRecientes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    Aún no se han registrado traslados entre almacenes.
                  </td>
                </tr>
              ) : (
                trasladosRecientes.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-500">
                      {formatearFecha(t.fecha_operacion)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      [{t.producto?.codigo_interno}] {t.producto?.nombre}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-700">{t.origen?.nombre || '-'}</span>
                      <span className="mx-1.5 text-indigo-600 font-bold">→</span>
                      <span className="font-medium text-indigo-700">
                        {t.destino?.nombre || '-'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-indigo-700">
                      {Number(t.cantidad_base).toFixed(3)} {t.producto?.unidad_base}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700">
                      {t.costo_unitario !== null && t.costo_unitario !== undefined
                        ? `S/ ${Number(t.costo_unitario).toFixed(2)}`
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate" title={t.motivo}>
                      {t.motivo || '-'}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-500">
                      {t.usuario?.nombre_completo || t.usuario?.username || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Confirmación Explícita */}
      <ConfirmModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={handleEjecutarOperacion}
        isLoading={isSubmitting}
        title={
          tipoOperacion === 'ingreso'
            ? 'Confirmar Ingreso de Mercadería'
            : tipoOperacion === 'salida'
            ? 'Confirmar Salida de Almacén'
            : tipoOperacion === 'traslado'
            ? 'Confirmar Traslado Físico entre Almacenes'
            : 'Confirmar Ajuste Físico de Inventario'
        }
        message={
          tipoOperacion === 'ingreso'
            ? `Se registrará el ingreso de ${totalBase} ${selectedProducto?.unidad_base}(s) de '${selectedProducto?.nombre}' en el almacén seleccionado.`
            : tipoOperacion === 'salida'
            ? `Se descontarán ${totalBase} ${selectedProducto?.unidad_base}(s) de '${selectedProducto?.nombre}'. Motivo: "${motivo}".`
            : tipoOperacion === 'traslado'
            ? `Se trasladarán ${totalBase} ${selectedProducto?.unidad_base}(s) de '${selectedProducto?.nombre}' transfiriendo su costo promedio real al almacén destino (Delta Global Cero).`
            : `Se aplicará una corrección de ${diferenciaBase} ${selectedProducto?.unidad_base}(s) al stock físico de '${selectedProducto?.nombre}'. Motivo: "${motivo}".`
        }
        confirmText="Sí, Ejecutar y Guardar"
      />
    </div>
  );
};
