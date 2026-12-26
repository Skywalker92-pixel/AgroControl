export const SUPPORT_CONFIG = {
  brandName: 'Automatrix',
  clientName: 'Agroinversiones Mendoza E.I.R.L.',
  whatsappNumber: '51994990694',
  phoneDisplay: '+51 994 990 694',
  phoneTel: '+51994990694',
  appVersion: '1.2.0',
} as const;

export function buildPasswordResetWhatsAppUrl(params: {
  username: string;
  codigoDispositivo: string;
}): string {
  const fecha = new Date().toLocaleString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const msg = [
    `Hola Soporte *${SUPPORT_CONFIG.brandName}*,`,
    `Solicito *restablecimiento de contraseña* en *${SUPPORT_CONFIG.clientName}*.`,
    `• Usuario: ${params.username.trim() || '(no ingresado)'}`,
    `• Terminal: ${params.codigoDispositivo}`,
    `• App: APK v${SUPPORT_CONFIG.appVersion}`,
    `• Fecha: ${fecha}`,
  ].join('\n');

  return `https://wa.me/${SUPPORT_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
}

export function buildSupportWhatsAppUrl(params: {
  username: string;
  codigoDispositivo: string;
  isOnline: boolean;
}): string {
  const fecha = new Date().toLocaleString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const msg = [
    `Hola Soporte *${SUPPORT_CONFIG.brandName}*, necesito asistencia técnica en *${SUPPORT_CONFIG.clientName}*.`,
    `• Usuario: ${params.username.trim() || '(sin iniciar sesión)'}`,
    `• Terminal: ${params.codigoDispositivo}`,
    `• App: APK v${SUPPORT_CONFIG.appVersion}`,
    `• Red: ${params.isOnline ? 'En línea' : 'Sin señal (Offline)'}`,
    `• Fecha: ${fecha}`,
    `• Consulta: `,
  ].join('\n');

  return `https://wa.me/${SUPPORT_CONFIG.whatsappNumber}?text=${encodeURIComponent(msg)}`;
}
