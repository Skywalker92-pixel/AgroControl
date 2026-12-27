import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Boxes,
  Layers,
  ClipboardList,
  ArrowLeftRight,
  Warehouse,
  CheckCircle2,
  Clock,
  Sprout,
  FileClock,
  AlertTriangle,
  Truck,
  Calendar,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useWarehouseStore } from '../store/warehouseStore';
import {
  stockApi,
  despachoApi,
  catalogoApi,
  reportesApi,
  kardexApi,
  distribucionApi,
} from '../api/services';

type PeriodoDashboard = 'hoy' | '7d' | '30d' | 'todo';

function calcularFechaDesde(periodo: PeriodoDashboard): string | undefined {
  if (periodo === 'todo') return undefined;
  const now = new Date();
  if (periodo === 'hoy') {
    return now.toISOString().slice(0, 10);
  }
  const d = new Date(now);
  d.setDate(d.getDate() - (periodo === '7d' ? 7 : 30));
  return d.toISOString().slice(0, 10);
}

export const Dashboard: React.FC = () => {
  const { usuario } = useAuthStore();
  const { almacenActivo } = useWarehouseStore();

  const [periodo, setPeriodo] = useState<PeriodoDashboard>('30d');
  const [stats, setStats] = useState({
    totalProductos: 0,
    totalFisico: 0,
    totalReservado: 0,
    totalDisponible: 0,
    proformasPendientes: 0,
    cargasEnRuta: 0,
  });
  const [proformasRecientes, setProformasRecientes] = useState<any[]>([]);
  const [alertasStock, setAlertasStock] = useState<any[]>([]);
  const [movimientosRecientes, setMovimientosRecientes] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const rol = usuario?.rol;
  const esVendedor = rol === 'VENDEDOR';

  useEffect(() => {
    const cargarDatos = async () => {
      setIsLoading(true);
      const fechaDesde = calcularFechaDesde(periodo);
      try {
        const [productos, stock, proformas, menorStockRes, kardexRes, cargasRes] =
          await Promise.all([
            catalogoApi.listarProductos(),
            stockApi.consultar(almacenActivo?.id),
            despachoApi.listarProformas({
              limit: 5,
              ubicacion_id: almacenActivo?.id,
              fecha_desde: fechaDesde,
            }),
            esVendedor
              ? Promise.resolve(null)
              : reportesApi
                  .menorStock({ ubicacion_id: almacenActivo?.id })
                  .catch(() => null),
            esVendedor
              ? Promise.resolve(null)
              : kardexApi
                  .consultar({
                    ubicacion_id: almacenActivo?.id,
                    fecha_desde: fechaDesde,
                    limit: 6,
                  })
                  .catch(() => null),
            distribucionApi
              .listarCargas({ estado: 'EN_RUTA' })
              .catch(() => []),
          ]);

        const fisico = stock.reduce((acc, s) => acc + s.cantidad_fisica, 0);
        const reservado = stock.reduce((acc, s) => acc + s.cantidad_reservada, 0);
        const disponible = stock.reduce((acc, s) => acc + s.cantidad_disponible, 0);

        const listaProformas = Array.isArray(proformas) ? proformas : proformas.items || [];
        const pendientes = listaProformas.filter(
          (p: any) => p.estado === 'RESERVADO' || p.estado === 'PREPARADO',
        ).length;

        const listaCargas = Array.isArray(cargasRes)
          ? cargasRes
          : (cargasRes as any)?.items || [];

        const listaAlertas = menorStockRes?.items || [];
        const listaMovs = kardexRes?.items || [];

        setStats({
          totalProductos: productos.length,
          totalFisico: fisico,
          totalReservado: reservado,
          totalDisponible: disponible,
          proformasPendientes: pendientes,
          cargasEnRuta: listaCargas.length,
        });

        setProformasRecientes(listaProformas);
        setAlertasStock(listaAlertas.slice(0, 6));
        setMovimientosRecientes(listaMovs);
      } catch (err) {
        console.error('Error al cargar dashboard:', err);
      } finally {
        setIsLoading(false);
      }
    };

    cargarDatos();
  }, [almacenActivo?.id, periodo, esVendedor]);

  return (
    <div className="space-y-6 md:space-y-8">
      {/* Banner de Bienvenida y Almacén Activo (100% assets locales sin URLs externas) */}
      <div className="relative bg-gradient-to-br from-[#163020] via-[#1f472e] to-[#2c6642] rounded-[2rem] md:rounded-[2.5rem] p-6 md:p-10 text-white shadow-[0_20px_40px_rgba(45,71,53,0.15)] flex flex-col md:flex-row justify-between items-start md:items-center gap-6 overflow-hidden min-h-[160px] md:min-h-[180px]">
        <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_15%_25%,#a8e0b9_0%,transparent_55%)] pointer-events-none"></div>

        {/* Curva Orgánica en el borde derecho */}
        <div className="absolute top-0 right-0 bottom-0 w-[35%] hidden md:block pointer-events-none">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="w-full h-full text-white/10 fill-current"
          >
            <path d="M100,0 L100,100 L0,100 C60,80 80,20 20,0 Z"></path>
          </svg>
        </div>

        <div className="absolute right-14 top-1/2 -translate-y-1/2 w-24 h-24 rounded-full bg-white/10 border border-white/15 items-center justify-center z-0 hidden lg:flex pointer-events-none">
          <Sprout className="w-12 h-12 text-[#a8e0b9]/80" />
        </div>

        <div className="relative z-10 max-w-2xl pt-1">
          <div className="flex items-center gap-2 mb-2 md:mb-3">
            <span className="text-[9px] md:text-[10px] font-bold uppercase tracking-[0.2em] text-[#a8e0b9]">
              Panel Administrativo Central
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-[2.3rem] font-black tracking-tight mb-3 leading-none">
            Bienvenido, <br className="md:hidden" /> {usuario?.nombre_completo || usuario?.username}
          </h1>
          <p className="text-xs md:text-sm text-white/90 font-medium flex items-center gap-2">
            <Warehouse className="w-4 h-4 text-[#a8e0b9] flex-shrink-0" />
            <span className="truncate">
              Almacén:{' '}
              <strong className="text-white font-extrabold tracking-wide">
                {almacenActivo ? `${almacenActivo.nombre} (${almacenActivo.codigo})` : 'Todos'}
              </strong>
            </span>
          </p>
        </div>

        <div className="relative z-10 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
          <Link
            to="/despacho"
            className="px-6 py-3.5 bg-[#21a559] hover:bg-[#1b8c4b] text-white font-bold rounded-full text-[13px] flex items-center justify-center gap-2.5 shadow-[0_8px_20px_rgba(33,165,89,0.35)] transition-all w-full sm:w-auto"
          >
            <ClipboardList className="w-4 h-4" />
            Nueva Proforma
          </Link>
          {!esVendedor && (
            <Link
              to="/movimientos"
              className="px-6 py-3.5 bg-[#eef3ef] hover:bg-[#dce5df] text-[#2d4735] font-bold rounded-full text-[13px] flex items-center justify-center gap-2.5 shadow-sm transition-all w-full sm:w-auto"
            >
              <ArrowLeftRight className="w-4 h-4 text-[#529363]" />
              Movimientos
            </Link>
          )}
        </div>
      </div>

      {/* Filtro de Periodo Operativo (RF-015) */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-5 py-3 rounded-2xl border border-[#dce5df]/70 shadow-sm">
        <div className="flex items-center gap-2 text-xs font-bold text-[#2d4735]">
          <Calendar className="w-4 h-4 text-[#529363]" />
          <span>Periodo de Indicadores:</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'hoy', label: 'Hoy' },
              { id: '7d', label: 'Últimos 7 días' },
              { id: '30d', label: 'Últimos 30 días' },
              { id: 'todo', label: 'Histórico' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodo(p.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                periodo === p.id
                  ? 'bg-[#21a559] text-white shadow-sm'
                  : 'bg-[#eef3ef] text-[#4a6352] hover:bg-[#dce5df]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tarjetas de Métricas Clave (Triple Saldo + Proformas Pendientes + Cargas en Ruta RF-013) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] border border-[#dce5df]/60 relative overflow-hidden group hover:shadow-md transition-shadow">
          <Sprout className="w-16 h-16 text-[#3b5e47]/5 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 text-[#7a9382] mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-[#eef3ef] flex items-center justify-center">
              <Boxes className="w-4 h-4 text-[#3b5e47]" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-[#4a6352] block">
              Catálogo Activo
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-[#2d4735] tracking-tight">
              {isLoading ? '...' : stats.totalProductos}
            </div>
            <span className="text-[10px] text-[#7a9382] font-semibold mt-1 block">
              Productos con unidad base
            </span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] border border-[#dce5df]/60 relative overflow-hidden group hover:shadow-md transition-shadow">
          <Sprout className="w-16 h-16 text-[#3b5e47]/5 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 text-[#7a9382] mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-[#eef3ef] flex items-center justify-center">
              <Layers className="w-4 h-4 text-[#3b5e47]" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-[#4a6352] block">
              Stock Físico
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-[#2d4735] tracking-tight">
              {isLoading ? '...' : stats.totalFisico.toFixed(2)}
            </div>
            <span className="text-[10px] text-[#7a9382] font-semibold mt-1 block">
              Existencias en almacén
            </span>
          </div>
        </div>

        <div className="bg-white p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] border border-[#dce5df]/60 relative overflow-hidden group hover:shadow-md transition-shadow">
          <Sprout className="w-16 h-16 text-[#3b5e47]/5 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 text-[#7a9382] mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-[#eef3ef] flex items-center justify-center">
              <Clock className="w-4 h-4 text-[#3b5e47]" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-[#4a6352] block">
              Stock Reservado
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-[#2d4735] tracking-tight">
              {isLoading ? '...' : stats.totalReservado.toFixed(2)}
            </div>
            <span className="text-[10px] text-[#7a9382] font-semibold mt-1 block">
              Comprometido por proformas
            </span>
          </div>
        </div>

        <div className="bg-[#f4f8f5] p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.02)] border border-[#529363]/20 relative overflow-hidden group">
          <Sprout className="w-16 h-16 text-[#529363]/10 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-white flex items-center justify-center shadow-sm">
              <CheckCircle2 className="w-4 h-4 text-[#529363]" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-[#3b5e47] block">
              Stock Disponible
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-[#2d4735] tracking-tight">
              {isLoading ? '...' : stats.totalDisponible.toFixed(2)}
            </div>
            <span className="text-[10px] text-[#529363] font-bold mt-1 block">
              Libre para venta inmediata
            </span>
          </div>
        </div>

        <Link
          to="/despacho"
          className="bg-amber-50/70 hover:bg-amber-50 p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.02)] border border-amber-200/80 relative overflow-hidden group transition-colors block"
        >
          <FileClock className="w-16 h-16 text-amber-600/10 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-white flex items-center justify-center shadow-sm">
              <FileClock className="w-4 h-4 text-amber-600" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-amber-900 block">
              Proformas Pendientes
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-amber-950 tracking-tight">
              {isLoading ? '...' : stats.proformasPendientes}
            </div>
            <span className="text-[10px] text-amber-800 font-bold mt-1 block">
              Por preparar o despachar →
            </span>
          </div>
        </Link>

        <Link
          to="/distribucion"
          className="bg-emerald-50/80 hover:bg-emerald-100/70 p-6 rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.02)] border border-emerald-200/80 relative overflow-hidden group transition-colors block"
        >
          <Truck className="w-16 h-16 text-emerald-600/10 absolute -bottom-3 -right-3 rotate-12 pointer-events-none" />
          <div className="flex items-center gap-3 mb-3 relative z-10">
            <div className="w-9 h-9 rounded-[12px] bg-white flex items-center justify-center shadow-sm">
              <Truck className="w-4 h-4 text-emerald-700" />
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-emerald-900 block">
              Cargas en Ruta
            </span>
          </div>
          <div className="relative z-10 pl-1">
            <div className="text-3xl font-black text-emerald-950 tracking-tight">
              {isLoading ? '...' : stats.cargasEnRuta}
            </div>
            <span className="text-[10px] text-emerald-800 font-bold mt-1 block">
              Vehículos activos hoy →
            </span>
          </div>
        </Link>
      </div>

      {/* Alertas de Stock Mínimo (RF-011) + Movimientos Recientes (RF-012) */}
      {!esVendedor && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Alertas de Stock Mínimo y Agotados */}
          <div className="bg-white rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] border border-[#dce5df]/60 p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-black text-[#2d4735] text-sm md:text-base flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                </div>
                Alertas de Stock Mínimo ({alertasStock.length})
              </h3>
              <Link
                to="/reportes"
                className="text-xs font-bold text-[#3b5e47] hover:underline"
              >
                Ver reporte →
              </Link>
            </div>

            {alertasStock.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#7a9382] font-semibold">
                Todo el inventario se encuentra por encima del stock mínimo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {alertasStock.map((al: any, idx: number) => {
                  const stockDisp = Number(al.cantidad_disponible ?? al.cantidad_fisica ?? 0);
                  const agotado = stockDisp <= 0;
                  return (
                    <div
                      key={`${al.producto_id || idx}-${al.ubicacion_id || idx}`}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#f9fbf9] border border-[#eef3ef] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#2d4735] truncate">
                          {al.producto_nombre || al.producto?.nombre || 'Producto'}
                        </div>
                        <div className="text-[11px] text-[#7a9382] truncate">
                          {al.ubicacion_nombre || al.ubicacion?.nombre || 'Almacén'} · Mín:{' '}
                          {al.stock_minimo ?? 10}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1 rounded-full font-mono font-black text-[11px] ${
                          agotado
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {agotado ? 'AGOTADO (0)' : `${stockDisp.toFixed(1)} un`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Movimientos Recientes de Inventario */}
          <div className="bg-white rounded-[1.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] border border-[#dce5df]/60 p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-black text-[#2d4735] text-sm md:text-base flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#eef3ef] flex items-center justify-center">
                  <ArrowLeftRight className="w-4 h-4 text-[#529363]" />
                </div>
                Movimientos Recientes de Inventario
              </h3>
              <Link
                to="/stock"
                className="text-xs font-bold text-[#3b5e47] hover:underline"
              >
                Ver Kárdex →
              </Link>
            </div>

            {movimientosRecientes.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#7a9382] font-semibold">
                No se registran movimientos en el periodo seleccionado.
              </div>
            ) : (
              <div className="space-y-2.5">
                {movimientosRecientes.map((m: any) => {
                  const cant = Number(m.cantidad_base ?? 0);
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#f9fbf9] border border-[#eef3ef] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#2d4735] truncate">
                          {m.producto?.nombre || 'Producto'}
                        </div>
                        <div className="text-[11px] text-[#7a9382] truncate">
                          {m.tipo} · {m.ubicacion?.nombre || 'Almacén'} ·{' '}
                          {new Date(m.fecha_operacion).toLocaleDateString('es-PE')}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono font-black text-xs ${
                          cant >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {cant >= 0 ? `+${cant.toFixed(1)}` : cant.toFixed(1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Proformas Recientes */}
      <div className="bg-white rounded-[1.5rem] md:rounded-[2.5rem] shadow-[0_10px_40px_rgba(0,0,0,0.03)] overflow-hidden relative p-2 md:p-4 pb-2 border border-[#dce5df]/50">
        <div className="absolute -bottom-20 -right-20 w-80 h-80 bg-gradient-to-tl from-emerald-800/10 to-transparent blur-2xl rounded-full z-0 pointer-events-none"></div>

        <div className="relative z-10">
          <div className="px-4 md:px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <h3 className="font-black text-[#2d4735] text-base md:text-lg flex items-center gap-3">
              <div className="w-9 h-9 md:w-11 md:h-11 rounded-[12px] md:rounded-[14px] bg-[#eef3ef] flex items-center justify-center">
                <ClipboardList className="w-4 h-4 md:w-5 md:h-5 text-[#529363]" />
              </div>
              Últimas Proformas
            </h3>
            <Link
              to="/despacho"
              className="text-[11px] md:text-[12px] text-[#3b5e47] font-bold hover:bg-[#eef3ef] px-4 md:px-5 py-2.5 rounded-full transition-colors flex items-center gap-2"
            >
              Ver todas →
            </Link>
          </div>

          <div className="overflow-x-auto px-2 md:px-4 pb-4 md:pb-6 mt-2">
            <table className="w-full text-left text-[12px] md:text-[13px] text-[#4a6352] min-w-[600px]">
              <thead className="bg-[#f4f8f5] text-[#7a9382] font-black uppercase tracking-[0.15em] text-[9px] md:text-[10px]">
                <tr>
                  <th className="px-4 md:px-6 py-3 md:py-4 rounded-l-full">Número</th>
                  <th className="px-4 md:px-6 py-3 md:py-4">Cliente</th>
                  <th className="px-4 md:px-6 py-3 md:py-4">Almacén</th>
                  <th className="px-4 md:px-6 py-3 md:py-4">Estado</th>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right rounded-r-full">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef3ef]">
                {proformasRecientes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 md:py-16 text-center">
                      <div className="flex flex-col items-center justify-center text-[#98b0a0]">
                        <Sprout className="w-8 h-8 md:w-10 md:h-10 mb-3 opacity-50" />
                        <span className="font-semibold text-xs md:text-sm">
                          No hay proformas registradas recientemente.
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  proformasRecientes.map((p) => {
                    const estadoColors: Record<string, string> = {
                      BORRADOR: 'bg-[#eef3ef] text-[#4a6352]',
                      RESERVADO: 'bg-[#e5f0fa] text-[#2c659e]',
                      PREPARADO: 'bg-[#fbf4e6] text-[#b3862b]',
                      DESPACHADO: 'bg-[#e5eee8] text-[#3b5e47]',
                      ANULADO: 'bg-[#fbe8e8] text-[#c94545]',
                    };

                    return (
                      <tr key={p.id} className="hover:bg-[#f9fbf9] transition-colors group">
                        <td className="px-4 md:px-6 py-3 md:py-4 font-mono font-bold text-[#2d4735]">
                          {p.numero}
                        </td>
                        <td className="px-4 md:px-6 py-3 md:py-4 font-bold text-[#4a6352] max-w-[150px] truncate">
                          {p.cliente?.razon_social || 'Cliente'}
                        </td>
                        <td className="px-4 md:px-6 py-3 md:py-4 font-medium max-w-[100px] truncate">
                          {p.ubicacion?.nombre || 'Almacén'}
                        </td>
                        <td className="px-4 md:px-6 py-3 md:py-4">
                          <span
                            className={`text-[9px] md:text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${
                              estadoColors[p.estado] || 'bg-[#eef3ef] text-[#7a9382]'
                            }`}
                          >
                            {p.estado}
                          </span>
                        </td>
                        <td className="px-4 md:px-6 py-3 md:py-4 text-right font-mono font-bold text-[#2d4735] text-[13px] md:text-[15px]">
                          S/ {Number(p.total).toFixed(2)}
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
    </div>
  );
};
