import React, { useEffect, useState } from 'react';
import {
  Building2,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Percent,
  Coins,
  Phone,
  Mail,
  MapPin,
  FileCheck2,
} from 'lucide-react';
import { toast } from 'sonner';
import { configuracionApi } from '../api/services';
import { ConfiguracionEmpresa as ConfiguracionEmpresaType } from '../types';
import { useAuthStore } from '../store/authStore';
import { Alert, PageHeader } from '../components/ui';

export const ConfiguracionEmpresa: React.FC = () => {
  const usuario = useAuthStore((state) => state.usuario);
  const esPropietario = usuario?.rol === 'ADMINISTRADOR_PROPIETARIO';

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [actualizadoEn, setActualizadoEn] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  const [form, setForm] = useState({
    ruc: '',
    razon_social: '',
    nombre_comercial: '',
    direccion: '',
    telefono: '',
    email: '',
    moneda_simbolo: 'S/',
    moneda_codigo: 'PEN',
    igv_porcentaje: 18,
  });
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');

  const isDirty = Boolean(initialSnapshot) && JSON.stringify(form) !== initialSnapshot;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const cargarConfiguracion = async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const data: ConfiguracionEmpresaType = await configuracionApi.obtenerEmpresa();
      const loaded = {
        ruc: data.ruc || '',
        razon_social: data.razon_social || '',
        nombre_comercial: data.nombre_comercial || '',
        direccion: data.direccion || '',
        telefono: data.telefono || '',
        email: data.email || '',
        moneda_simbolo: data.moneda_simbolo || 'S/',
        moneda_codigo: data.moneda_codigo || 'PEN',
        igv_porcentaje: Number(data.igv_porcentaje ?? 18),
      };
      setForm(loaded);
      setInitialSnapshot(JSON.stringify(loaded));
      setActualizadoEn(data.actualizado_en || null);
    } catch (err: any) {
      setFeedback({
        tipo: 'error',
        texto:
          err.response?.data?.message ||
          'No se pudo cargar la configuración general de la empresa.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    cargarConfiguracion();
  }, []);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!esPropietario) return;

    setIsSaving(true);
    setFeedback(null);
    try {
      const actualizada = await configuracionApi.actualizarEmpresa({
        ruc: form.ruc.trim(),
        razon_social: form.razon_social.trim(),
        nombre_comercial: form.nombre_comercial.trim() || null,
        direccion: form.direccion.trim() || null,
        telefono: form.telefono.trim() || null,
        email: form.email.trim() || null,
        moneda_simbolo: form.moneda_simbolo.trim() || 'S/',
        moneda_codigo: form.moneda_codigo.trim().toUpperCase() || 'PEN',
        igv_porcentaje: Number(form.igv_porcentaje),
      });

      setActualizadoEn(actualizada.actualizado_en || new Date().toISOString());
      setInitialSnapshot(JSON.stringify(form));
      const msg =
        'Configuración fiscal y comercial actualizada correctamente (caché Edge sincronizada).';
      setFeedback({ tipo: 'ok', texto: msg });
      toast.success(msg);
    } catch (err: any) {
      const msg =
        err.response?.data?.message || 'Error al guardar la configuración de la empresa.';
      setFeedback({ tipo: 'error', texto: msg });
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Configuración de Empresa"
        description="Datos fiscales, encabezado de documentos comerciales y parámetros tributarios"
        icon={<Building2 className="w-6 h-6" />}
        breadcrumbs={[{ label: 'Configuración Empresa' }]}
        actions={
          <button
            type="button"
            onClick={cargarConfiguracion}
            disabled={isLoading || isSaving}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-btn text-xs inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Recargar
          </button>
        }
      />

      {isDirty && esPropietario && (
        <Alert variant="warning" title="Cambios sin guardar">
          Tienes modificaciones pendientes en el formulario. Presiona &quot;Guardar Configuración&quot; antes de salir.
        </Alert>
      )}

      {!esPropietario && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5 font-medium">
          <Lock className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Modo de solo lectura:</strong> Únicamente el rol{' '}
            <span className="font-bold">Administrador Propietario</span> está autorizado para
            modificar el RUC, razón social o porcentaje de IGV.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 ${
            feedback.tipo === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}
        >
          {feedback.tipo === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.texto}</span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-400">
          Cargando configuración empresarial...
        </div>
      ) : (
        <form
          onSubmit={handleGuardar}
          className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
        >
          <div className="p-6 space-y-6 text-xs">
            {/* Bloque 1: Identificación Fiscal */}
            <div>
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-emerald-700" />
                Identificación Fiscal y Comercial
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    RUC (11 dígitos) *
                  </label>
                  <input
                    type="text"
                    required
                    pattern="\d{11}"
                    maxLength={11}
                    disabled={!esPropietario}
                    placeholder="20608945123"
                    value={form.ruc}
                    onChange={(e) =>
                      setForm({ ...form, ruc: e.target.value.replace(/\D/g, '').slice(0, 11) })
                    }
                    className="w-full p-2.5 border border-slate-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-slate-700 font-semibold mb-1">
                    Razón Social *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    disabled={!esPropietario}
                    placeholder="AGROCONTROL DISTRIBUCIONES S.A.C."
                    value={form.razon_social}
                    onChange={(e) => setForm({ ...form, razon_social: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block text-slate-700 font-semibold mb-1">
                    Nombre Comercial
                  </label>
                  <input
                    type="text"
                    maxLength={150}
                    disabled={!esPropietario}
                    placeholder="AgroControl Pro"
                    value={form.nombre_comercial}
                    onChange={(e) => setForm({ ...form, nombre_comercial: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>

            {/* Bloque 2: Ubicación y Contacto */}
            <div className="pt-4 border-t border-slate-100">
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-emerald-700" />
                Domicilio Fiscal y Contacto en Documentos
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-slate-700 font-semibold mb-1">
                    Dirección Fiscal / Local Principal
                  </label>
                  <input
                    type="text"
                    maxLength={250}
                    disabled={!esPropietario}
                    placeholder="Av. Principal 123 - Local Comercial"
                    value={form.direccion}
                    onChange={(e) => setForm({ ...form, direccion: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400" /> Teléfono Comercial
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    disabled={!esPropietario}
                    placeholder="ej. +51 999 888 777"
                    value={form.telefono}
                    onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-slate-400" /> Correo Corporativo
                  </label>
                  <input
                    type="email"
                    maxLength={100}
                    disabled={!esPropietario}
                    placeholder="contacto@agrocontrol.pe"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>

            {/* Bloque 3: Moneda e Impuestos */}
            <div className="pt-4 border-t border-slate-100">
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-3 flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-emerald-700" />
                Moneda e Impuestos
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Símbolo de Moneda *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    disabled={!esPropietario}
                    value={form.moneda_simbolo}
                    onChange={(e) => setForm({ ...form, moneda_simbolo: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">
                    Código ISO Moneda *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    disabled={!esPropietario}
                    value={form.moneda_codigo}
                    onChange={(e) =>
                      setForm({ ...form, moneda_codigo: e.target.value.toUpperCase() })
                    }
                    className="w-full p-2.5 border border-slate-300 rounded-lg font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1 flex items-center gap-1">
                    <Percent className="w-3.5 h-3.5 text-slate-400" /> IGV (%) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    required
                    disabled={!esPropietario}
                    value={form.igv_porcentaje}
                    onChange={(e) =>
                      setForm({ ...form, igv_porcentaje: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full p-2.5 border border-slate-300 rounded-lg font-mono font-bold focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Pie de Formulario */}
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500">
              {actualizadoEn
                ? `Última actualización: ${new Date(actualizadoEn).toLocaleString('es-PE')}`
                : 'Configuración sincronizada con Cloudflare KV & Neon PostgreSQL'}
            </span>

            {esPropietario && (
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs inline-flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50 self-end sm:self-auto"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Guardando cambios...' : 'Guardar Configuración'}
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
