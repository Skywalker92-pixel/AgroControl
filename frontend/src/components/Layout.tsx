import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export const Layout: React.FC = () => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <div className="flex h-screen overflow-hidden bg-gradient-to-br from-[#e8ede9] via-[#eef3ef] to-[#e4ebe6] text-[#2d4735] font-sans">
      {/* Overlay para móviles cuando el sidebar está abierto */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-[#2d4735]/40 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar con clases responsivas y desplazamiento propio */}
      <div
        className={`fixed lg:static inset-y-0 left-0 z-50 h-screen flex-shrink-0 transform ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0 transition-transform duration-300 ease-in-out`}
      >
        <Sidebar onClose={() => setIsMobileMenuOpen(false)} />
      </div>

      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-screen relative overflow-hidden">
        <Header onMenuClick={() => setIsMobileMenuOpen(true)} />
        <main className="flex-1 min-h-0 p-4 md:p-6 lg:p-8 overflow-y-auto relative z-10">
          <Outlet />
        </main>
      </div>

      {/* Estilos globales para esconder la scrollbar pero mantener scroll en todo el layout */}
      <style dangerouslySetInnerHTML={{__html: `
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .no-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}} />
    </div>
  );
};
