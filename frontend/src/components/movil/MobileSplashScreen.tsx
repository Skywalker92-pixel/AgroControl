import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

const SPLASH_SHOWN_KEY = 'agrocontrol_movil_splash_shown';

/**
 * Splash Screen animado corto (~1.1s) exclusivo para el APK Android y vistas /movil/*.
 * - Corre solo una vez al abrir la aplicación (no interrumpe navegación interna).
 * - Animaciones 100% GPU (transform + opacity) con respeto a prefers-reduced-motion.
 */
export const MobileSplashScreen: React.FC = () => {
  const shouldShow = (() => {
    if (typeof window === 'undefined') return false;
    const isMobileContext =
      Capacitor.isNativePlatform() || window.location.pathname.startsWith('/movil');
    if (!isMobileContext) return false;
    try {
      // En modo desarrollo mostramos el splash al recargar para facilitar la vista previa
      if (import.meta.env.DEV) return true;
      return sessionStorage.getItem(SPLASH_SHOWN_KEY) !== '1';
    } catch {
      return true;
    }
  })();

  const [visible, setVisible] = useState(shouldShow);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!shouldShow) return;

    try {
      sessionStorage.setItem(SPLASH_SHOWN_KEY, '1');
    } catch {
      // ignore
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 250 : 1050;
    const exitMs = prefersReduced ? 120 : 260;

    const tExit = window.setTimeout(() => setExiting(true), holdMs);
    const tHide = window.setTimeout(() => setVisible(false), holdMs + exitMs);

    return () => {
      window.clearTimeout(tExit);
      window.clearTimeout(tHide);
    };
  }, [shouldShow]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-label="Cargando Agroinversiones Mendoza"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between px-6 py-12 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] transition-opacity duration-300 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        backgroundColor: '#030b14',
        backgroundImage:
          'radial-gradient(ellipse 80% 50% at 50% 35%, rgba(16, 185, 129, 0.22), transparent 65%), radial-gradient(ellipse 70% 45% at 50% 80%, rgba(56, 189, 248, 0.14), transparent 65%)',
      }}
    >
      <div />

      {/* Bloque central animado GPU */}
      <div className="flex flex-col items-center text-center movil-splash-logo">
        <img
          src="/icons/logo-mendoza-transparent.png"
          alt="Agroinversiones Mendoza E.I.R.L."
          className="w-52 max-w-[65vw] h-auto object-contain"
          style={{
            filter:
              'drop-shadow(0 0 1.5px #ffffff) drop-shadow(0 0 3px #ffffff) drop-shadow(0 0 8px rgba(255,255,255,0.9))',
          }}
        />

        <p className="mt-4 text-xs font-bold uppercase tracking-[0.2em] text-[#34D399]">
          Sistema de Carga y Ruta
        </p>

        {/* Barra de progreso suave */}
        <div className="mt-5 w-40 h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-[#059669] via-[#34D399] to-[#38BDF8] movil-splash-bar" />
        </div>
      </div>

      {/* Firma inferior Automatrix */}
      <div className="text-center">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.22em] text-white/75">
          AUTOMATRIX
        </p>
      </div>
    </div>
  );
};
