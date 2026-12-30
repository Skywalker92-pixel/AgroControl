import React, { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { HelpCenterModal } from './HelpCenterModal';
import { ProfilePasswordModal } from './ProfilePasswordModal';
import { OnboardingTour } from './OnboardingTour';
import { useAuthStore } from '../store/authStore';

export const Layout: React.FC = () => {
  const usuario = useAuthStore((s) => s.usuario);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('agrocontrol_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);

  useEffect(() => {
    if (!usuario?.id) return;
    const key = `agrocontrol_tour_done_${usuario.id}`;
    if (!localStorage.getItem(key)) {
      setIsTourOpen(true);
    }
  }, [usuario?.id]);

  const handleToggleCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('agrocontrol_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignorar si storage no está disponible
      }
      return next;
    });
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-[#FBF8F1] dark:bg-[#0B1120] text-[#0F291E] dark:text-slate-100 font-sans transition-colors">
      {/* Overlay móvil */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar estable con scroll independiente */}
      <div
        className={`fixed lg:static inset-y-0 left-0 z-50 h-dvh flex-shrink-0 transform ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0 transition-transform duration-200 ease-in-out`}
      >
        <Sidebar
          onClose={() => setIsMobileMenuOpen(false)}
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleCollapse}
        />
      </div>

      {/* Área principal con Header persistente y scroll independiente */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-dvh overflow-hidden">
        <Header
          onMenuClick={() => setIsMobileMenuOpen(true)}
          onOpenHelp={() => setIsHelpOpen(true)}
          onOpenProfile={() => setIsProfileOpen(true)}
        />
        <main className="flex-1 min-h-0 p-4 md:p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>

      <HelpCenterModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onStartTour={() => setIsTourOpen(true)}
      />
      <ProfilePasswordModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />
      <OnboardingTour
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
      />
    </div>
  );
};
