import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoadingState } from './components/ui';
import { useThemeStore } from './store/themeStore';

// Superficie PC cargada bajo demanda (React.lazy — Fase 07 C6: APK < 150KB gzip)
const Layout = lazy(() => import('./components/Layout').then((m) => ({ default: m.Layout })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Catalogo = lazy(() => import('./pages/Catalogo').then((m) => ({ default: m.Catalogo })));
const Almacenes = lazy(() => import('./pages/Almacenes').then((m) => ({ default: m.Almacenes })));
const StockKardex = lazy(() => import('./pages/StockKardex').then((m) => ({ default: m.StockKardex })));
const Movimientos = lazy(() => import('./pages/Movimientos').then((m) => ({ default: m.Movimientos })));
const Despacho = lazy(() => import('./pages/Despacho').then((m) => ({ default: m.Despacho })));
const Clientes = lazy(() => import('./pages/Clientes').then((m) => ({ default: m.Clientes })));
const CuentasPorCobrar = lazy(() =>
  import('./pages/CuentasPorCobrar').then((m) => ({ default: m.CuentasPorCobrar })),
);
const DevRespaldos = lazy(() =>
  import('./pages/DevRespaldos').then((m) => ({ default: m.DevRespaldos })),
);
const Reportes = lazy(() => import('./pages/Reportes').then((m) => ({ default: m.Reportes })));
const Distribucion = lazy(() => import('./pages/Distribucion').then((m) => ({ default: m.Distribucion })));
const OperacionesObservadas = lazy(() =>
  import('./pages/OperacionesObservadas').then((m) => ({ default: m.OperacionesObservadas })),
);
const DispositivosMoviles = lazy(() =>
  import('./pages/DispositivosMoviles').then((m) => ({ default: m.DispositivosMoviles })),
);
const Usuarios = lazy(() => import('./pages/Usuarios').then((m) => ({ default: m.Usuarios })));
const Auditoria = lazy(() => import('./pages/Auditoria').then((m) => ({ default: m.Auditoria })));
const ConfiguracionEmpresa = lazy(() =>
  import('./pages/ConfiguracionEmpresa').then((m) => ({ default: m.ConfiguracionEmpresa })),
);

// Módulos Móviles Offline-First (MOD-M01 al MOD-M07)
import { MovilLayout } from './components/movil/MovilLayout';
import { MobileSplashScreen } from './components/movil/MobileSplashScreen';
import { MovilLogin } from './pages/movil/MovilLogin';
import { MiCarga } from './pages/movil/MiCarga';
import { ClientesMovil } from './pages/movil/ClientesMovil';
import { NuevaVenta } from './pages/movil/NuevaVenta';
import { CierreJornada } from './pages/movil/CierreJornada';
import { ColaSincronizacion } from './pages/movil/ColaSincronizacion';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

export const App: React.FC = () => {
  const isNativeApk = Capacitor.isNativePlatform();
  const theme = useThemeStore((s) => s.theme);

  return (
    <QueryClientProvider client={queryClient}>
      <MobileSplashScreen />
      <Toaster theme={theme} richColors position="top-right" closeButton />
      <BrowserRouter>
        <Suspense fallback={<LoadingState label="Cargando módulo..." className="min-h-[60dvh]" />}>
          <Routes>
          {/* Autenticación Web Central y Móvil */}
          <Route
            path="/login"
            element={isNativeApk ? <Navigate to="/movil/login" replace /> : <Login />}
          />
          <Route path="/movil/login" element={<MovilLogin />} />
          {/* Ruta oculta blindada exclusiva de desarrolladores ProFarm (RF-130) */}
          <Route path="/dev/respaldos" element={<DevRespaldos />} />

          {/* ================================================================= */}
          {/* SUPERFICIE MÓVIL: VENDEDORES Y REPARTIDORES EN RUTA (HITO 12)       */}
          {/* ================================================================= */}
          <Route
            path="/movil"
            element={
              <ProtectedRoute
                allowedRoles={[
                  'VENDEDOR',
                  'ADMINISTRADOR_PROPIETARIO',
                  'ADMINISTRADOR_SECUNDARIO',
                ]}
              />
            }
          >
            <Route element={<MovilLayout />}>
              <Route index element={<Navigate to="/movil/carga" replace />} />
              <Route path="carga" element={<MiCarga />} />
              <Route path="clientes" element={<ClientesMovil />} />
              <Route path="venta" element={<NuevaVenta />} />
              <Route path="cierre" element={<CierreJornada />} />
              <Route path="sincronizacion" element={<ColaSincronizacion />} />
            </Route>
          </Route>

          {/* ================================================================= */}
          {/* SUPERFICIE PC: ADMINISTRACIÓN Y CONTROL COMERCIAL CENTRAL           */}
          {/* En el APK nativo Android, la raíz redirige siempre al módulo Ruta   */}
          {/* ================================================================= */}
          {isNativeApk ? (
            <Route path="*" element={<Navigate to="/movil/carga" replace />} />
          ) : (
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/catalogo" element={<Catalogo />} />
              <Route
                path="/almacenes"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                      'OPERADOR_ALMACEN',
                    ]}
                  />
                }
              >
                <Route index element={<Almacenes />} />
              </Route>
              <Route path="/stock" element={<StockKardex />} />
              <Route
                path="/movimientos"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                      'OPERADOR_ALMACEN',
                    ]}
                  />
                }
              >
                <Route index element={<Movimientos />} />
              </Route>
              <Route path="/despacho" element={<Despacho />} />
              <Route path="/distribucion" element={<Distribucion />} />
              <Route path="/clientes" element={<Clientes />} />
              <Route
                path="/creditos"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                      'OPERADOR_ALMACEN',
                    ]}
                  />
                }
              >
                <Route index element={<CuentasPorCobrar />} />
              </Route>
              <Route path="/reportes" element={<Reportes />} />
              <Route
                path="/operaciones-observadas"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                      'OPERADOR_ALMACEN',
                    ]}
                  />
                }
              >
                <Route index element={<OperacionesObservadas />} />
              </Route>
              <Route
                path="/dispositivos"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                    ]}
                  />
                }
              >
                <Route index element={<DispositivosMoviles />} />
              </Route>
              <Route
                path="/usuarios"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                    ]}
                  />
                }
              >
                <Route index element={<Usuarios />} />
              </Route>
              <Route
                path="/auditoria"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                    ]}
                  />
                }
              >
                <Route index element={<Auditoria />} />
              </Route>
              <Route
                path="/configuracion"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      'ADMINISTRADOR_PROPIETARIO',
                      'ADMINISTRADOR_SECUNDARIO',
                    ]}
                  />
                }
              >
                <Route index element={<ConfiguracionEmpresa />} />
              </Route>
            </Route>
          </Route>
          )}

          <Route
            path="*"
            element={<Navigate to={isNativeApk ? '/movil/carga' : '/'} replace />}
          />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
