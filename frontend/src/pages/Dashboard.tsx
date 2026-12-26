import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Boxes,
  Layers,
  ClipboardList,
  ArrowLeftRight,
  PlusCircle,
  MinusCircle,
  Truck,
  FileText,
  AlertTriangle,
  ShieldAlert,
  Calendar,
  Warehouse,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useWarehouseStore } from '../store/warehouseStore';
import {
  stockApi,
  despachoApi,
  catalogoApi,
  distribucionApi,
  reportesApi,
  syncApi,
} from '../api/services';
import { Badge, Button, Card, ErrorState, Skeleton } from '../components/ui';

interface DashboardMetrics {
  totalProductos: number | null;
  stockBajo: number | null;
  agotados: number | null;
  proformasPendientes: number | null;
  rutasActivas: number | null;
  discrepancias: number | null;
  observadas: number | null;
}

export const Dashboard: React.FC = () => {
  const { usuario } = useAuthStore();
  const { almacenActivo } = useWarehouseStore();

  const [metrics, setMetrics] = useState<DashboardMetrics>({
    totalProductos: null,
    stockBajo: null,
    agotados: null,
    proformasPendientes: null,
    rutasActivas: null,
    discrepancias: null,
    observadas: null,
  });
  const [proformasRecientes, setProformasRecientes] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const rol = usuario?.rol;
  const esVendedor = rol === 'VENDEDOR';
  const esAlmacen = rol === 'OPERADOR_ALMACEN';
  const puedeVerObservadas =
    rol === 'ADMINISTRADOR_PROPIETARIO' ||
    rol === 'ADMINISTRADOR_SECUNDARIO' ||
    rol === 'OPERADOR_ALMACEN';
  const puedeOperarInventario = !esVendedor;

  const cargarDashboard = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const [prodRes, stockRes, profRes, cargasRes, concRes, obsRes] =
          await Promise.allSettled([
            catalogoApi.listarProductos(),
            stockApi.consultar(almacenActivo?.id, undefined, signal),
            despachoApi.listarProformas({ limit: 5 }),
            distribucionApi.listarCargas({ estado: 'EN_RUTA', limit: 1 }),
            puedeOperarInventario
              ? reportesApi.conciliacion(almacenActivo?.id)
              : Promise.resolve(null),
            puedeVerObservadas
              ? syncApi.operacionesObservadas({ estado_sync: 'OBSERVADA', limit: 1 })
              : Promise.resolve(null),
          ]);

        if (signal?.aborted) return;

        let totalProductos: number | null = null;
        const minimosMap = new Map<string, number>();
        if (prodRes.status === 'fulfilled') {
          totalProductos = prodRes.value.length;
          prodRes.value.forEach((p) => {
            if (p.stock_minimo !== undefined && p.stock_minimo !== null) {
              minimosMap.set(p.id, Number(p.stock_minimo));
            }
          });
        }

        let stockBajo: number | null = null;
        let agotados: number | null = null;
        if (stockRes.status === 'fulfilled') {
          const items = stockRes.value;
          agotados = items.filter((s) => Number(s.cantidad_disponible) <= 0).length;
          stockBajo = items.filter((s) => {
            const disp = Number(s.cantidad_disponible);
            const min = minimosMap.get(s.producto.id);
            return min !== undefined && min > 0 && disp > 0 && disp <= min;
          }).length;
        }

        let proformasPendientes: number | null = null;
        if (profRes.status === 'fulfilled') {
          const raw = profRes.value;
          const lista = Array.isArray(raw) ? raw : raw?.items || [];
          setProformasRecientes(lista.slice(0, 5));
          proformasPendientes = lista.filter(
            (p: any) => p.estado === 'RESERVADO' || p.estado === 'PREPARADO',
          ).length;
        }

        let rutasActivas: number | null = null;
        if (cargasRes.status === 'fulfilled' && cargasRes.value) {
          rutasActivas = Number(cargasRes.value.total ?? cargasRes.value.items?.length ?? 0);
        }

        let discrepancias: number | null = null;
        if (concRes.status === 'fulfilled' && concRes.value) {
          discrepancias = Number(concRes.value.total_discrepancias ?? 0);
        }

        let observadas: number | null = null;
        if (obsRes.status === 'fulfilled' && obsRes.value) {
          observadas = Number(obsRes.value.total ?? obsRes.value.items?.length ?? 0);
        }

        if (
          prodRes.status === 'rejected' &&
          stockRes.status === 'rejected' &&
          profRes.status === 'rejected'
        ) {
          setLoadError('No se pudo conectar con el servidor para cargar los indicadores.');
        }

        setMetrics({
          totalProductos,
          stockBajo,
          agotados,
          proformasPendientes,
          rutasActivas,
          discrepancias,
          observadas,
        });
      } catch {
        if (!signal?.aborted) {
          setLoadError('No se pudieron obtener los indicadores de la jornada.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [almacenActivo?.id, puedeOperarInventario, puedeVerObservadas],
  );

  useEffect(() => {
    const controller = new AbortController();
    cargarDashboard(controller.signal);
    return () => controller.abort();
  }, [cargarDashboard]);

  const fechaActual = new Date().toLocaleDateString('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const accionesRapidas = [
    ...(puedeOperarInventario
      ? [
          {
            to: '/movimientos?op=ingreso',
            label: 'Nuevo ingreso',
            icon: PlusCircle,
            tone: 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]',
          },
          {
            to: '/movimientos?op=salida',
            label: 'Nueva salida',
            icon: MinusCircle,
            tone: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]',
          },
          {
            to: '/movimientos?op=traslado',
            label: 'Realizar traslado',
            icon: ArrowLeftRight,
            tone: 'bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]',
          },
        ]
      : []),
    ...(!esVendedor
      ? [
          {
            to: '/catalogo',
            label: 'Registrar producto',
            icon: Boxes,
            tone: 'bg-[#F1F5F9] text-[#0F172A] border-[#E2E8F0]',
          },
        ]
      : []),
    {
      to: '/despacho',
      label: 'Nuevo pedido',
      icon: ClipboardList,
      tone: 'bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]',
    },
    {
      to: '/stock',
      label: 'Consultar stock',
      icon: Layers,
      tone: 'bg-[#F1F5F9] text-[#0F172A] border-[#E2E8F0]',
    },
    {
      to: '/reportes',
      label: 'Consultar reportes',
      icon: FileText,
      tone: 'bg-[#F1F5F9] text-[#0F172A] border-[#E2E8F0]',
    },
  ];

  const kpiCards = [
    {
      key: 'productos',
      label: 'Productos registrados',
      value: metrics.totalProductos,
      helper: 'Catálogo activo',
      to: '/catalogo',
      icon: Boxes,
      highlight: 'text-[#0F172A]',
      show: true,
    },
    {
      key: 'stock-bajo',
      label: 'Stock bajo',
      value: metrics.stockBajo,
      helper: 'Por debajo del mínimo',
      to: '/stock?estado=bajo',
      icon: AlertTriangle,
      highlight:
        metrics.stockBajo && metrics.stockBajo > 0 ? 'text-[#A16207]' : 'text-[#0F172A]',
      show: true,
    },
    {
      key: 'agotados',
      label: 'Productos agotados',
      value: metrics.agotados,
      helper: 'Sin disponible en almacén',
      to: '/stock?estado=agotado',
      icon: Layers,
      highlight:
        metrics.agotados && metrics.agotados > 0 ? 'text-[#B91C1C]' : 'text-[#0F172A]',
      show: true,
    },
    {
      key: 'pendientes',
      label: 'Pedidos pendientes',
      value: metrics.proformasPendientes,
      helper: 'Por preparar o despachar',
      to: '/despacho',
      icon: ClipboardList,
      highlight: 'text-[#1D4ED8]',
      show: !esAlmacen || metrics.proformasPendientes !== null,
    },
    {
      key: 'rutas',
      label: 'Rutas activas',
      value: metrics.rutasActivas,
      helper: 'Cargas en circulación',
      to: '/distribucion',
      icon: Truck,
      highlight: 'text-[#6D28D9]',
      show: true,
    },
    {
      key: 'discrepancias',
      label: 'Diferencias de inventario',
      value: metrics.discrepancias,
      helper: 'Conciliación Kárdex',
      to: '/reportes',
      icon: AlertTriangle,
      highlight:
        metrics.discrepancias && metrics.discrepancias > 0
          ? 'text-[#B91C1C]'
          : 'text-[#15803D]',
      show: puedeOperarInventario,
    },
    {
      key: 'observadas',
      label: 'Operaciones observadas',
      value: metrics.observadas,
      helper: 'Pendientes de revisión',
      to: '/operaciones-observadas',
      icon: ShieldAlert,
      highlight:
        metrics.observadas && metrics.observadas > 0 ? 'text-[#C2410C]' : 'text-[#0F172A]',
      show: puedeVerObservadas,
    },
  ].filter((c) => c.show);

  const alertasOperativas: Array<{ id: string; texto: string; to: string; tone: 'danger' | 'warning' }> = [];
  if (metrics.agotados && metrics.agotados > 0) {
    alertasOperativas.push({
      id: 'agotados',
      texto: `Tienes ${metrics.agotados} producto(s) agotado(s) en ${almacenActivo?.nombre || 'el almacén'}.`,
      to: '/stock?estado=agotado',
      tone: 'danger',
    });
  }
  if (metrics.stockBajo && metrics.stockBajo > 0) {
    alertasOperativas.push({
      id: 'bajo',
      texto: `Hay ${metrics.stockBajo} producto(s) con stock por debajo del mínimo configurado.`,
      to: '/stock?estado=bajo',
      tone: 'warning',
    });
  }
  if (metrics.discrepancias && metrics.discrepancias > 0) {
    alertasOperativas.push({
      id: 'conc',
      texto: `Se detectaron ${metrics.discrepancias} discrepancia(s) entre el Kárdex y el saldo físico.`,
      to: '/reportes',
      tone: 'danger',
    });
  }
  if (metrics.observadas && metrics.observadas > 0) {
    alertasOperativas.push({
      id: 'obs',
      texto: `Existen ${metrics.observadas} operación(es) móvil(es) observada(s) esperando resolución.`,
      to: '/operaciones-observadas',
      tone: 'warning',
    });
  }

  return (
    <div className="space-y-6">
      {/* Saludo de jornada + almacén activo */}
      <Card className="bg-white border-[#E2E8F0]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1.5 capitalize">
                <Calendar className="w-3.5 h-3.5 text-[#166534]" aria-hidden="true" />
                {fechaActual}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#166534]">
                <Warehouse className="w-3.5 h-3.5" aria-hidden="true" />
                {almacenActivo
                  ? `[${almacenActivo.codigo}] ${almacenActivo.nombre}`
                  : 'Todos los almacenes'}
              </span>
            </div>
            <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">
              Hola, {usuario?.nombre_completo || usuario?.username}
            </h1>
            <p className="text-sm text-[#475569]">
              Resumen operativo en tiempo real y accesos directos autorizados para tu rol.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => cargarDashboard()}
            loading={isLoading}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Actualizar panel
          </Button>
        </div>
      </Card>

      {loadError && <ErrorState message={loadError} onRetry={() => cargarDashboard()} />}

      {/* Acciones rápidas personalizadas */}
      <section aria-label="Acciones rápidas" className="space-y-2.5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#475569]">
          Acciones rápidas
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
          {accionesRapidas.map((act) => {
            const Icon = act.icon;
            return (
              <Link
                key={act.label}
                to={act.to}
                className={`min-h-[48px] p-3 rounded-card border font-semibold text-xs flex items-center gap-2.5 transition-shadow hover:shadow-sm ${act.tone}`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="leading-tight">{act.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Indicadores principales (solo datos reales) */}
      <section aria-label="Indicadores principales" className="space-y-2.5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#475569]">
          Indicadores del almacén
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.key}
                to={card.to}
                className="bg-white rounded-card border border-[#E2E8F0] p-4 shadow-sm hover:border-[#166534] hover:shadow-md transition-all flex flex-col justify-between gap-3 group"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#475569]">{card.label}</span>
                  <span className="w-8 h-8 rounded-btn bg-[#F1F5F9] text-[#166534] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                </div>
                {isLoading ? (
                  <Skeleton className="h-8 w-20" />
                ) : (
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-2xl font-bold font-mono ${card.highlight}`}>
                      {card.value !== null ? card.value : 'No disponible'}
                    </span>
                    <span className="text-[11px] font-semibold text-[#166534] inline-flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                      Ver
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>
                )}
                <span className="text-[11px] text-[#64748B]">{card.helper}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Alertas Operativas y Actividad Reciente */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3">
          <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#A16207]" aria-hidden="true" />
            Alertas operativas
          </h2>

          {isLoading ? (
            <Skeleton rows={3} className="h-10 w-full" />
          ) : alertasOperativas.length === 0 ? (
            <p className="text-xs text-[#475569] py-4">
              Sin alertas críticas pendientes en el almacén seleccionado.
            </p>
          ) : (
            <ul className="space-y-2">
              {alertasOperativas.map((al) => (
                <li key={al.id}>
                  <Link
                    to={al.to}
                    className={`flex items-center justify-between gap-3 p-3 rounded-btn border text-xs font-medium transition-colors ${
                      al.tone === 'danger'
                        ? 'bg-[#FEE2E2]/60 border-[#FCA5A5] text-[#7F1D1D] hover:bg-[#FEE2E2]'
                        : 'bg-[#FEF3C7]/60 border-[#FCD34D] text-[#78350F] hover:bg-[#FEF3C7]'
                    }`}
                  >
                    <span>{al.texto}</span>
                    <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#166534]" aria-hidden="true" />
              Actividad reciente de pedidos
            </h2>
            <Link
              to="/despacho"
              className="text-xs font-semibold text-[#166534] hover:underline"
            >
              Ver todos
            </Link>
          </div>

          {isLoading ? (
            <Skeleton rows={3} className="h-10 w-full" />
          ) : proformasRecientes.length === 0 ? (
            <p className="text-xs text-[#475569] py-4">
              Aún no se han registrado pedidos o proformas recientes.
            </p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {proformasRecientes.map((p) => (
                <div
                  key={p.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-[#0F172A] block">
                      {p.numero}
                    </span>
                    <span className="text-[#64748B] truncate block">
                      {p.cliente?.razon_social || 'Cliente'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <Badge
                      tone={
                        p.estado === 'DESPACHADO'
                          ? 'success'
                          : p.estado === 'ANULADO'
                          ? 'danger'
                          : 'info'
                      }
                    >
                      {p.estado}
                    </Badge>
                    <span className="font-mono font-bold text-[#0F172A]">
                      S/ {Number(p.total || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
