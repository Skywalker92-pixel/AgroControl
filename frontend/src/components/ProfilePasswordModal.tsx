import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, User } from 'lucide-react';
import { toast } from 'sonner';
import { Modal, Button, Alert, FormField } from './ui';
import { authApi } from '../api/services';
import { normalizeHttpError } from '../lib/httpError';
import { useAuthStore } from '../store/authStore';

export interface ProfilePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROL_DESCRIPCIONES: Record<string, string> = {
  ADMINISTRADOR_PROPIETARIO: 'Propietario — Control total del sistema, finanzas y configuración',
  ADMINISTRADOR_SECUNDARIO: 'Administrador Secundario — Operación comercial, almacén y usuarios',
  OPERADOR_ALMACEN: 'Operador de Almacén — Entradas, salidas, traslados, ajustes y despachos',
  VENDEDOR: 'Vendedor en Ruta — Ventas móviles, clientes y proformas autorizadas',
};

export const ProfilePasswordModal: React.FC<ProfilePasswordModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { usuario, logout } = useAuthStore();
  const [passwordActual, setPasswordActual] = useState('');
  const [passwordNueva, setPasswordNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [verActual, setVerActual] = useState(false);
  const [verNueva, setVerNueva] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const resetForm = () => {
    setPasswordActual('');
    setPasswordNueva('');
    setConfirmacion('');
    setErrorMsg(null);
    setVerActual(false);
    setVerNueva(false);
  };

  const handleClose = () => {
    if (isSaving) return;
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (passwordNueva.length < 8 || passwordNueva.length > 72) {
      setErrorMsg('La nueva contraseña debe tener entre 8 y 72 caracteres.');
      return;
    }

    if (passwordNueva !== confirmacion) {
      setErrorMsg('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    setIsSaving(true);
    try {
      await authApi.cambiarPassword(passwordActual, passwordNueva);
      toast.success('Contraseña actualizada. Por seguridad, vuelve a iniciar sesión.');
      resetForm();
      onClose();
      logout();
    } catch (err) {
      setErrorMsg(
        normalizeHttpError(err, {
          fallbackMessage: 'No se pudo cambiar la contraseña.',
        }).message,
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Mi Perfil y Seguridad"
      subtitle="Consulta tu rol asignado o actualiza tu contraseña de acceso"
      size="md"
    >
      <div className="space-y-5">
        <div className="p-3.5 rounded-card bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-[#DCFCE7] text-[#166534] flex items-center justify-center shrink-0">
            <User className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 text-xs space-y-1">
            <p className="font-bold text-sm text-[#0F172A] truncate">
              {usuario?.nombre_completo || usuario?.username}
            </p>
            <p className="text-[#475569] font-mono">Usuario: @{usuario?.username}</p>
            <p className="text-[#166534] font-semibold inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{usuario?.rol ? ROL_DESCRIPCIONES[usuario.rol] || usuario.rol : ''}</span>
            </p>
          </div>
        </div>

        {errorMsg && (
          <Alert variant="danger" title="No se pudo actualizar">
            {errorMsg}
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField label="Contraseña actual" htmlFor="perfil-pass-actual" required>
            <div className="relative">
              <input
                id="perfil-pass-actual"
                type={verActual ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={passwordActual}
                onChange={(e) => setPasswordActual(e.target.value)}
                className="w-full min-h-[40px] pl-3 pr-10 py-2 text-sm border border-[#CBD5E1] rounded-field focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
              />
              <button
                type="button"
                onClick={() => setVerActual((v) => !v)}
                aria-label={verActual ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                {verActual ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </FormField>

          <FormField
            label="Nueva contraseña"
            htmlFor="perfil-pass-nueva"
            required
            hint="Mínimo 8 y máximo 72 caracteres. Al guardar se cerrarán tus sesiones activas para aplicar el cambio."
          >
            <div className="relative">
              <input
                id="perfil-pass-nueva"
                type={verNueva ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={passwordNueva}
                onChange={(e) => setPasswordNueva(e.target.value)}
                className="w-full min-h-[40px] pl-3 pr-10 py-2 text-sm border border-[#CBD5E1] rounded-field focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
              />
              <button
                type="button"
                onClick={() => setVerNueva((v) => !v)}
                aria-label={verNueva ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                {verNueva ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </FormField>

          <FormField label="Confirmar nueva contraseña" htmlFor="perfil-pass-confirm" required>
            <input
              id="perfil-pass-confirm"
              type={verNueva ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={confirmacion}
              onChange={(e) => setConfirmacion(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#CBD5E1] rounded-field focus:outline-none focus:ring-2 focus:ring-[#166534]/30 focus:border-[#166534]"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <Button variant="outline" onClick={handleClose} disabled={isSaving}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={isSaving}
              loadingText="Actualizando..."
              leftIcon={<KeyRound className="w-4 h-4" />}
            >
              Actualizar Contraseña
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
