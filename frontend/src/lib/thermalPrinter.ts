import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export type PaperWidthMm = 58 | 80;

export interface BluetoothDeviceInfo {
  name: string;
  address: string;
}

export interface ThermalPrinterConfig {
  paperWidthMm: PaperWidthMm;
  printerName: string;
  printerAddress: string;
  autoCut: boolean;
  copies: number;
}

export interface TicketVentaData {
  empresaNombre?: string;
  empresaRuc?: string;
  empresaDireccion?: string;
  empresaTelefono?: string;
  codigoOperacion: string;
  fechaIso: string;
  vendedorNombre?: string;
  vehiculoPlaca?: string;
  clienteNombre: string;
  clienteDocumento?: string;
  metodoPago: string;
  items: Array<{
    nombre: string;
    cantidadTexto: string;
    precioUnitario: number;
    subtotal: number;
  }>;
  total: number;
  montoCobrado: number;
  vuelto?: number;
  observaciones?: string;
}

export interface TicketCierreData {
  empresaNombre?: string;
  fechaIso: string;
  vendedorNombre: string;
  vehiculoPlaca: string;
  codigoCarga: string;
  totalOperaciones: number;
  totalVendido: number;
  totalEfectivo: number;
  totalDigital: number;
  totalPendiente: number;
  items: Array<{
    nombre: string;
    cargado: number;
    vendido: number;
    restante: number;
  }>;
}

interface BluetoothPrinterPlugin {
  listBondedDevices(): Promise<{ devices: BluetoothDeviceInfo[] }>;
  printRaw(options: { address: string; dataBase64: string }): Promise<{ printed: boolean }>;
}

const BluetoothPrinter = registerPlugin<BluetoothPrinterPlugin>('BluetoothPrinter');

const CONFIG_KEY = 'agrocontrol_thermal_printer_config_v1';

export const DEFAULT_PRINTER_CONFIG: ThermalPrinterConfig = {
  paperWidthMm: 80, // 80mm por defecto (48 columnas), configurable a 58mm (32 columnas)
  printerName: '',
  printerAddress: '',
  autoCut: true,
  copies: 1,
};

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getColumnsForPaper(widthMm: PaperWidthMm): number {
  return widthMm === 58 ? 32 : 48;
}

/**
 * Normaliza tildes y caracteres especiales para compatibilidad universal
 * con cualquier tiquetera térmica ESC/POS (Xprinter, Goojprt, Epson, Bixolon).
 */
export function sanitizeEscPosText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ñ]/g, 'n')
    .replace(/[Ñ]/g, 'N')
    .replace(/[°º]/g, 'o')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function padLine(left: string, right: string, cols: number): string {
  const l = sanitizeEscPosText(left);
  const r = sanitizeEscPosText(right);
  const space = cols - l.length - r.length;
  if (space >= 1) {
    return `${l}${' '.repeat(space)}${r}`;
  }
  const maxLeft = Math.max(1, cols - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function centerLine(text: string, cols: number): string {
  const clean = sanitizeEscPosText(text).slice(0, cols);
  const pad = Math.max(0, Math.floor((cols - clean.length) / 2));
  return `${' '.repeat(pad)}${clean}`;
}

function separator(cols: number, char = '-'): string {
  return char.repeat(cols);
}

function formatMoney(n: number): string {
  return `S/ ${Number(n || 0).toFixed(2)}`;
}

function formatFechaLocal(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/**
 * Construye el texto plano formateado para 80mm (48 cols) o 58mm (32 cols).
 */
export function buildTicketVentaText(
  data: TicketVentaData,
  paperWidthMm: PaperWidthMm = 80,
): string {
  const cols = getColumnsForPaper(paperWidthMm);
  const lines: string[] = [];

  lines.push(centerLine(data.empresaNombre || 'AGROCONTROL DISTRIBUCIONES S.A.C.', cols));
  if (data.empresaRuc) lines.push(centerLine(`RUC: ${data.empresaRuc}`, cols));
  if (data.empresaDireccion) lines.push(centerLine(data.empresaDireccion, cols));
  if (data.empresaTelefono) lines.push(centerLine(`Tel: ${data.empresaTelefono}`, cols));
  lines.push(separator(cols, '='));
  lines.push(centerLine('NOTA DE VENTA EN RUTA', cols));
  lines.push(separator(cols, '-'));

  lines.push(padLine('Ticket:', data.codigoOperacion.slice(0, 12).toUpperCase(), cols));
  lines.push(padLine('Fecha:', formatFechaLocal(data.fechaIso), cols));
  if (data.vehiculoPlaca) lines.push(padLine('Vehiculo:', data.vehiculoPlaca, cols));
  if (data.vendedorNombre) lines.push(padLine('Vendedor:', data.vendedorNombre.slice(0, 22), cols));
  lines.push(padLine('Cliente:', data.clienteNombre.slice(0, cols - 9), cols));
  if (data.clienteDocumento) lines.push(padLine('Doc:', data.clienteDocumento, cols));

  lines.push(separator(cols, '-'));
  lines.push(padLine('PRODUCTO / CANT', 'IMPORTE', cols));
  lines.push(separator(cols, '-'));

  for (const item of data.items) {
    lines.push(sanitizeEscPosText(item.nombre).slice(0, cols));
    const detalle = `  ${item.cantidadTexto} x ${formatMoney(item.precioUnitario)}`;
    lines.push(padLine(detalle, formatMoney(item.subtotal), cols));
  }

  lines.push(separator(cols, '='));
  lines.push(padLine('TOTAL A PAGAR:', formatMoney(data.total), cols));
  lines.push(padLine(`PAGO (${data.metodoPago}):`, formatMoney(data.montoCobrado), cols));
  if (data.vuelto && data.vuelto > 0) {
    lines.push(padLine('VUELTO:', formatMoney(data.vuelto), cols));
  }
  if (data.observaciones) {
    lines.push(separator(cols, '-'));
    lines.push(sanitizeEscPosText(`Obs: ${data.observaciones}`).slice(0, cols * 2));
  }

  lines.push(separator(cols, '-'));
  lines.push(centerLine('Gracias por su preferencia', cols));
  lines.push(centerLine(`AgroControl Pro (${paperWidthMm}mm)`, cols));
  lines.push('');

  return lines.join('\n');
}

export function buildTicketCierreText(
  data: TicketCierreData,
  paperWidthMm: PaperWidthMm = 80,
): string {
  const cols = getColumnsForPaper(paperWidthMm);
  const lines: string[] = [];

  lines.push(centerLine(data.empresaNombre || 'AGROCONTROL DISTRIBUCIONES S.A.C.', cols));
  lines.push(separator(cols, '='));
  lines.push(centerLine('CIERRE DE JORNADA EN RUTA', cols));
  lines.push(separator(cols, '-'));
  lines.push(padLine('Fecha:', formatFechaLocal(data.fechaIso), cols));
  lines.push(padLine('Carga:', data.codigoCarga, cols));
  lines.push(padLine('Vehiculo:', data.vehiculoPlaca, cols));
  lines.push(padLine('Vendedor:', data.vendedorNombre.slice(0, 22), cols));
  lines.push(padLine('Ventas:', String(data.totalOperaciones), cols));
  lines.push(separator(cols, '-'));
  lines.push(padLine('TOTAL VENDIDO:', formatMoney(data.totalVendido), cols));
  lines.push(padLine('Efectivo:', formatMoney(data.totalEfectivo), cols));
  lines.push(padLine('Digital (Yape/Plin):', formatMoney(data.totalDigital), cols));
  lines.push(padLine('Credito/Pendiente:', formatMoney(data.totalPendiente), cols));
  lines.push(separator(cols, '-'));
  lines.push(padLine('STOCK BODEGA MOVIL', 'CARG/VEND/REST', cols));
  lines.push(separator(cols, '-'));

  for (const it of data.items) {
    lines.push(sanitizeEscPosText(it.nombre).slice(0, cols));
    lines.push(padLine('  Resumen:', `${it.cargado} / ${it.vendido} / ${it.restante}`, cols));
  }

  lines.push(separator(cols, '='));
  lines.push(centerLine(`Formato ${paperWidthMm}mm - AgroControl Pro`, cols));
  lines.push('');

  return lines.join('\n');
}

export function buildTestPageText(paperWidthMm: PaperWidthMm = 80): string {
  const cols = getColumnsForPaper(paperWidthMm);
  return [
    centerLine('AGROCONTROL PRO', cols),
    separator(cols, '='),
    centerLine(`PRUEBA IMPRESORA ${paperWidthMm}MM`, cols),
    separator(cols, '-'),
    padLine('Ancho hoja:', `${paperWidthMm} mm (${cols} cols)`, cols),
    padLine('Estado:', 'CONEXION OK', cols),
    padLine('Fecha:', formatFechaLocal(new Date().toISOString()), cols),
    separator(cols, '-'),
    '1234567890'.repeat(Math.ceil(cols / 10)).slice(0, cols),
    separator(cols, '='),
    centerLine('Impresion termica verificada', cols),
    '',
  ].join('\n');
}

/**
 * Convierte texto plano en comandos binarios ESC/POS (init + texto + avance + corte)
 * codificados en Base64 para enviarlos al socket Bluetooth SPP nativo.
 */
export function encodeEscPosBase64(text: string, autoCut = true): string {
  const bytes: number[] = [];

  // ESC @ (Reset / inicializar impresora)
  bytes.push(0x1b, 0x40);
  // ESC t 0 (Tabla ASCII estándar)
  bytes.push(0x1b, 0x74, 0x00);

  const clean = sanitizeEscPosText(text);
  for (let i = 0; i < clean.length; i++) {
    bytes.push(clean.charCodeAt(i) & 0xff);
  }

  // Avance de 4 líneas para liberar el papel del cabezal
  bytes.push(0x0a, 0x0a, 0x0a, 0x0a);

  // GS V 66 0 (Corte parcial automático si la tiquetera lo soporta)
  if (autoCut) {
    bytes.push(0x1d, 0x56, 0x42, 0x00);
  }

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function loadPrinterConfig(): Promise<ThermalPrinterConfig> {
  try {
    const { value } = await Preferences.get({ key: CONFIG_KEY });
    if (value) {
      const parsed = JSON.parse(value) as Partial<ThermalPrinterConfig>;
      return {
        ...DEFAULT_PRINTER_CONFIG,
        ...parsed,
        paperWidthMm: parsed.paperWidthMm === 58 ? 58 : 80,
      };
    }
  } catch {
    // Fallback web localStorage
  }

  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ThermalPrinterConfig>;
      return {
        ...DEFAULT_PRINTER_CONFIG,
        ...parsed,
        paperWidthMm: parsed.paperWidthMm === 58 ? 58 : 80,
      };
    }
  } catch {
    // Ignorar
  }

  return { ...DEFAULT_PRINTER_CONFIG };
}

export async function savePrinterConfig(
  config: ThermalPrinterConfig,
): Promise<ThermalPrinterConfig> {
  const normalized: ThermalPrinterConfig = {
    ...DEFAULT_PRINTER_CONFIG,
    ...config,
    paperWidthMm: config.paperWidthMm === 58 ? 58 : 80,
    copies: Math.max(1, Math.min(3, Number(config.copies) || 1)),
  };

  const payload = JSON.stringify(normalized);
  try {
    await Preferences.set({ key: CONFIG_KEY, value: payload });
  } catch {
    // Fallback
  }
  try {
    localStorage.setItem(CONFIG_KEY, payload);
  } catch {
    // Ignorar
  }
  return normalized;
}

export async function listPairedBluetoothPrinters(): Promise<BluetoothDeviceInfo[]> {
  if (!isNativeAndroid()) {
    return [];
  }
  const res = await BluetoothPrinter.listBondedDevices();
  return res.devices || [];
}

/**
 * Imprime un texto formateado ESC/POS:
 * - En Android APK: envía directo vía Bluetooth SPP a la tiquetera configurada.
 * - En navegador Web: abre diálogo de impresión térmica (58mm/80mm) como respaldo.
 */
export async function printThermalText(
  text: string,
  overrideConfig?: Partial<ThermalPrinterConfig>,
): Promise<{ mode: 'bluetooth' | 'browser'; paperWidthMm: PaperWidthMm }> {
  const saved = await loadPrinterConfig();
  const cfg: ThermalPrinterConfig = { ...saved, ...overrideConfig };

  if (isNativeAndroid()) {
    if (!cfg.printerAddress) {
      throw new Error(
        'No hay ninguna tiquetera Bluetooth seleccionada. Abre el botón de Impresora (arriba) para elegirla.',
      );
    }
    const dataBase64 = encodeEscPosBase64(text, cfg.autoCut);
    const copies = Math.max(1, Math.min(3, cfg.copies || 1));
    for (let i = 0; i < copies; i++) {
      await BluetoothPrinter.printRaw({
        address: cfg.printerAddress,
        dataBase64,
      });
    }
    return { mode: 'bluetooth', paperWidthMm: cfg.paperWidthMm };
  }

  // Fallback para navegador PC / Web
  const win = window.open('', '_blank', 'width=380,height=640');
  if (!win) {
    throw new Error('El navegador bloqueó la ventana de impresión. Permite pop-ups e intenta de nuevo.');
  }
  const widthCss = cfg.paperWidthMm === 58 ? '58mm' : '80mm';
  win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Ticket ${cfg.paperWidthMm}mm - AgroControl Pro</title>
    <style>
      @page { size: ${widthCss} auto; margin: 0; }
      body {
        width: ${widthCss};
        margin: 0 auto;
        padding: 4mm 2mm;
        font-family: 'Courier New', monospace;
        font-size: ${cfg.paperWidthMm === 58 ? '10px' : '11px'};
        line-height: 1.25;
        white-space: pre;
        color: #000;
      }
    </style>
  </head>
  <body>${text.replace(/</g, '&lt;')}</body>
</html>`);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
    win.close();
  }, 150);

  return { mode: 'browser', paperWidthMm: cfg.paperWidthMm };
}
