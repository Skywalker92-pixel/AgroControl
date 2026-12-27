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
  empresaLema?: string;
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
  igvPorcentaje?: number;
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
  empresaRuc?: string;
  empresaDireccion?: string;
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

// Datos referenciales por defecto (se reemplazan automáticamente por Configuración de Empresa)
const DEFAULT_EMPRESA = {
  nombre: 'AGROINVERSIONES MENDOZA E.I.R.L.',
  lema: 'Calidad - Garantia - Puntualidad',
  ruc: '20609451238',
  direccion: 'Av. Panamericana Sur Km 298 - Ica',
  telefono: '994-990-694',
};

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
  return `${l.slice(0, maxLeft)} ${r}`.slice(0, cols);
}

function centerLine(text: string, cols: number): string {
  const clean = sanitizeEscPosText(text).slice(0, cols);
  const pad = Math.max(0, Math.floor((cols - clean.length) / 2));
  return `${' '.repeat(pad)}${clean}`;
}

function wrapText(text: string, cols: number): string[] {
  const clean = sanitizeEscPosText(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if (!line) {
      line = w.slice(0, cols);
    } else if (line.length + 1 + w.length <= cols) {
      line = `${line} ${w}`;
    } else {
      out.push(line);
      line = w.slice(0, cols);
    }
  }
  if (line) out.push(line);
  return out;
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
 * Convierte un monto en Soles a texto estilo comprobante peruano:
 * Ej. 143.50 -> "CIENTO CUARENTA Y TRES CON 50/100 SOLES"
 */
export function numeroALetrasSoles(monto: number): string {
  const safe = Number.isFinite(monto) && monto >= 0 ? monto : 0;
  const entero = Math.floor(safe);
  const centavos = Math.round((safe - entero) * 100)
    .toString()
    .padStart(2, '0');

  const unidades = [
    '',
    'UN',
    'DOS',
    'TRES',
    'CUATRO',
    'CINCO',
    'SEIS',
    'SIETE',
    'OCHO',
    'NUEVE',
    'DIEZ',
    'ONCE',
    'DOCE',
    'TRECE',
    'CATORCE',
    'QUINCE',
    'DIECISEIS',
    'DIECISIETE',
    'DIECIOCHO',
    'DIECINUEVE',
    'VEINTE',
  ];
  const decenas = [
    '',
    '',
    'VEINTI',
    'TREINTA',
    'CUARENTA',
    'CINCUENTA',
    'SESENTA',
    'SETENTA',
    'OCHENTA',
    'NOVENTA',
  ];
  const centenas = [
    '',
    'CIENTO',
    'DOSCIENTOS',
    'TRESCIENTOS',
    'CUATROCIENTOS',
    'QUINIENTOS',
    'SEISCIENTOS',
    'SETECIENTOS',
    'OCHOCIENTOS',
    'NOVECIENTOS',
  ];

  const menorMil = (n: number): string => {
    if (n === 0) return '';
    if (n === 100) return 'CIEN';
    const c = Math.floor(n / 100);
    const r = n % 100;
    let out = c > 0 ? centenas[c] : '';
    if (r > 0) {
      if (out) out += ' ';
      if (r <= 20) {
        out += unidades[r];
      } else if (r < 30) {
        out += `VEINTI${unidades[r - 20]}`;
      } else {
        const d = Math.floor(r / 10);
        const u = r % 10;
        out += u > 0 ? `${decenas[d]} Y ${unidades[u]}` : decenas[d];
      }
    }
    return out;
  };

  let textoEntero = 'CERO';
  if (entero > 0 && entero < 1_000_000) {
    const miles = Math.floor(entero / 1000);
    const resto = entero % 1000;
    const partes: string[] = [];
    if (miles === 1) partes.push('MIL');
    else if (miles > 1) partes.push(`${menorMil(miles)} MIL`);
    if (resto > 0) partes.push(menorMil(resto));
    textoEntero = partes.join(' ');
  } else if (entero >= 1_000_000) {
    textoEntero = String(entero);
  }

  return `${textoEntero} CON ${centavos}/100 SOLES`;
}

/**
 * Ticket de Venta Interno estilo comprobante peruano (80mm = 48 cols | 58mm = 32 cols).
 * Incluye desglose referencial Op. Gravada + IGV (18%), monto en letras y aviso legal interno.
 */
export function buildTicketVentaText(
  data: TicketVentaData,
  paperWidthMm: PaperWidthMm = 80,
): string {
  const cols = getColumnsForPaper(paperWidthMm);
  const lines: string[] = [];

  const empresa = data.empresaNombre || DEFAULT_EMPRESA.nombre;
  const lema = data.empresaLema || DEFAULT_EMPRESA.lema;
  const ruc = data.empresaRuc || DEFAULT_EMPRESA.ruc;
  const direccion = data.empresaDireccion || DEFAULT_EMPRESA.direccion;
  const telefono = data.empresaTelefono || DEFAULT_EMPRESA.telefono;
  const igvPct = data.igvPorcentaje ?? 18;
  const serieInterna = `NV01-${data.codigoOperacion.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  const condicion = data.metodoPago === 'PENDIENTE' ? 'CREDITO' : 'CONTADO';

  // 1. Cabecera Empresa (debajo del logo gráfico oficial)
  lines.push(centerLine(`RUC: ${ruc}`, cols));
  for (const l of wrapText(direccion, cols)) lines.push(centerLine(l, cols));
  lines.push(centerLine(`Tel: ${telefono}`, cols));

  // 2. Título y Serie Interna
  lines.push(separator(cols, '='));
  lines.push(centerLine('NOTA DE VENTA INTERNA', cols));
  lines.push(centerLine(serieInterna, cols));
  lines.push(separator(cols, '='));

  // 3. Datos de Operación, Ruta y Cliente
  lines.push(padLine('Fecha:', formatFechaLocal(data.fechaIso), cols));
  lines.push(padLine('Condicion:', condicion, cols));
  if (data.vehiculoPlaca) lines.push(padLine('Vehiculo:', data.vehiculoPlaca, cols));
  if (data.vendedorNombre) {
    lines.push(padLine('Vendedor:', data.vendedorNombre.slice(0, cols - 10), cols));
  }
  lines.push(padLine('Cliente:', data.clienteNombre.slice(0, cols - 9), cols));
  if (data.clienteDocumento) {
    lines.push(padLine('DNI/RUC:', data.clienteDocumento, cols));
  }

  // 4. Detalle de Productos
  lines.push(separator(cols, '-'));
  if (paperWidthMm === 80) {
    // 48 cols exactos: CANT(6) + ' ' + DESC(21) + ' ' + P.U.(8) + ' ' + IMPORTE(10) = 48
    lines.push('CANT   DESCRIPCION               P.U.    IMPORTE');
  } else {
    lines.push(padLine('CANT / PRODUCTO', 'IMPORTE', cols));
  }
  lines.push(separator(cols, '-'));

  for (const item of data.items) {
    if (paperWidthMm === 80) {
      const cantCol = sanitizeEscPosText(item.cantidadTexto).slice(0, 6).padEnd(6, ' ');
      const descCol = sanitizeEscPosText(item.nombre).slice(0, 21).padEnd(21, ' ');
      const puCol = Number(item.precioUnitario || 0)
        .toFixed(2)
        .padStart(8, ' ');
      const subCol = Number(item.subtotal || 0)
        .toFixed(2)
        .padStart(10, ' ');
      lines.push(`${cantCol} ${descCol} ${puCol} ${subCol}`.slice(0, cols));
    } else {
      lines.push(sanitizeEscPosText(item.nombre).slice(0, cols));
      const detalle = ` ${item.cantidadTexto} x ${formatMoney(item.precioUnitario)}`;
      lines.push(padLine(detalle, formatMoney(item.subtotal), cols));
    }
  }

  // 5. Desglose Referencial Op. Gravada + IGV + Total
  const total = Number(Number(data.total || 0).toFixed(2));
  const opGravada = Number((total / (1 + igvPct / 100)).toFixed(2));
  const igvMonto = Number((total - opGravada).toFixed(2));
  const cobrado = Number(Number(data.montoCobrado || 0).toFixed(2));
  const saldoPendiente = Number(Math.max(0, total - cobrado).toFixed(2));

  lines.push(separator(cols, '-'));
  lines.push(padLine('OP. GRAVADA:', formatMoney(opGravada), cols));
  lines.push(padLine(`I.G.V. (${igvPct}%):`, formatMoney(igvMonto), cols));
  lines.push(separator(cols, '='));
  lines.push(padLine('TOTAL A PAGAR:', formatMoney(total), cols));
  lines.push(separator(cols, '='));

  // Importe en letras
  for (const l of wrapText(`SON: ${numeroALetrasSoles(total)}`, cols)) {
    lines.push(l);
  }

  // Cobranza
  lines.push(separator(cols, '-'));
  lines.push(padLine(`PAGO (${data.metodoPago}):`, formatMoney(cobrado), cols));
  if (data.vuelto && data.vuelto > 0) {
    lines.push(padLine('VUELTO:', formatMoney(data.vuelto), cols));
  }
  if (saldoPendiente > 0.009) {
    lines.push(padLine('SALDO PENDIENTE:', formatMoney(saldoPendiente), cols));
  }

  if (data.observaciones) {
    lines.push(separator(cols, '-'));
    for (const l of wrapText(`Obs: ${data.observaciones}`, cols)) {
      lines.push(l);
    }
  }

  // 6. Aviso Legal Interno y Pie de Marca
  lines.push(separator(cols, '-'));
  lines.push(centerLine('DOCUMENTO DE CONTROL INTERNO', cols));
  lines.push(centerLine('NO VALIDO COMO COMPROBANTE SUNAT', cols));
  lines.push(separator(cols, '-'));
  lines.push(centerLine('Gracias por su preferencia!', cols));
  lines.push(centerLine('AgroControl Pro', cols));
  for (const l of wrapText('Sistema desarrollado por Automatrix', cols)) {
    lines.push(centerLine(l, cols));
  }
  lines.push('');

  return lines.join('\n');
}

/**
 * Ticket de Acta de Cierre de Ruta (80mm = 48 cols | 58mm = 32 cols).
 * Incluye arqueo de dinero, sobrantes físicos a devolver y bloque de doble firma.
 */
export function buildTicketCierreText(
  data: TicketCierreData,
  paperWidthMm: PaperWidthMm = 80,
): string {
  const cols = getColumnsForPaper(paperWidthMm);
  const lines: string[] = [];

  const empresa = data.empresaNombre || DEFAULT_EMPRESA.nombre;
  const ruc = data.empresaRuc || DEFAULT_EMPRESA.ruc;

  // 1. Cabecera Empresa (debajo del logo gráfico oficial)
  lines.push(centerLine(`RUC: ${ruc}`, cols));
  lines.push(separator(cols, '='));
  lines.push(centerLine('ACTA DE CIERRE DE RUTA', cols));
  lines.push(separator(cols, '='));

  // 2. Datos de Jornada
  lines.push(padLine('Fecha:', formatFechaLocal(data.fechaIso), cols));
  lines.push(padLine('Carga:', data.codigoCarga, cols));
  lines.push(padLine('Vehiculo:', data.vehiculoPlaca, cols));
  lines.push(padLine('Vendedor:', data.vendedorNombre.slice(0, cols - 10), cols));
  lines.push(padLine('Nro. Ventas:', String(data.totalOperaciones), cols));

  // 3. Arqueo de Caja
  lines.push(separator(cols, '-'));
  lines.push(centerLine('ARQUEO DE DINERO (LIQUIDACION)', cols));
  lines.push(separator(cols, '-'));
  lines.push(padLine('EFECTIVO (En mano):', formatMoney(data.totalEfectivo), cols));
  lines.push(padLine('DIGITAL (Yape/Plin):', formatMoney(data.totalDigital), cols));
  lines.push(padLine('CREDITO (Por cobrar):', formatMoney(data.totalPendiente), cols));
  lines.push(separator(cols, '='));
  lines.push(padLine('TOTAL VENDIDO:', formatMoney(data.totalVendido), cols));
  lines.push(separator(cols, '='));
  for (const l of wrapText(`SON: ${numeroALetrasSoles(data.totalVendido)}`, cols)) {
    lines.push(l);
  }

  // 4. Sobrantes Físicos a Devolver al Almacén Central
  lines.push(separator(cols, '-'));
  lines.push(centerLine('SOBRANTES A DEVOLVER AL ALMACEN', cols));
  lines.push(separator(cols, '-'));
  if (paperWidthMm === 80) {
    lines.push('PRODUCTO                    CARG   VEND    DEV');
  } else {
    lines.push(padLine('PRODUCTO', 'CARG/VEND/DEV', cols));
  }
  lines.push(separator(cols, '-'));

  for (const it of data.items) {
    if (paperWidthMm === 80) {
      const prodCol = sanitizeEscPosText(it.nombre).slice(0, 26).padEnd(26, ' ');
      const cCol = String(it.cargado).padStart(6, ' ');
      const vCol = String(it.vendido).padStart(6, ' ');
      const dCol = String(it.restante).padStart(7, ' ');
      lines.push(`${prodCol} ${cCol} ${vCol} ${dCol}`.slice(0, cols));
    } else {
      lines.push(sanitizeEscPosText(it.nombre).slice(0, cols));
      lines.push(padLine('  C/V/Dev:', `${it.cargado}/${it.vendido}/${it.restante}`, cols));
    }
  }

  // 5. Bloque de Doble Firma (Vendedor + Almacén/Liquidador)
  lines.push(separator(cols, '='));
  lines.push(centerLine('CONFORMIDAD DE ENTREGA', cols));
  lines.push('');
  lines.push('');
  lines.push(centerLine('__________________________', cols));
  lines.push(centerLine('Firma Vendedor / Chofer', cols));
  lines.push('');
  lines.push('');
  lines.push(centerLine('__________________________', cols));
  lines.push(centerLine('V.B. Almacen / Liquidador', cols));
  lines.push(separator(cols, '-'));
  lines.push(centerLine('DOCUMENTO INTERNO DE LIQUIDACION', cols));
  lines.push(centerLine('AgroControl Pro', cols));
  for (const l of wrapText('Sistema desarrollado por Automatrix', cols)) {
    lines.push(centerLine(l, cols));
  }
  lines.push('');

  return lines.join('\n');
}

export function buildTestPageText(paperWidthMm: PaperWidthMm = 80): string {
  const cols = getColumnsForPaper(paperWidthMm);
  return [
    ...wrapText(DEFAULT_EMPRESA.nombre, cols).map((l) => centerLine(l, cols)),
    centerLine(`RUC: ${DEFAULT_EMPRESA.ruc}`, cols),
    separator(cols, '='),
    centerLine(`PRUEBA TIQUETERA ${paperWidthMm}MM`, cols),
    separator(cols, '-'),
    padLine('Ancho hoja:', `${paperWidthMm} mm (${cols} cols)`, cols),
    padLine('Estado:', 'CONEXION OK', cols),
    padLine('Fecha:', formatFechaLocal(new Date().toISOString()), cols),
    separator(cols, '-'),
    '1234567890'.repeat(Math.ceil(cols / 10)).slice(0, cols),
    separator(cols, '='),
    centerLine('Impresion termica verificada', cols),
    centerLine('AgroControl Pro', cols),
    ...wrapText('Sistema desarrollado por Automatrix', cols).map((l) => centerLine(l, cols)),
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
        paperWidthMm: 80,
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
        paperWidthMm: 80,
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
    paperWidthMm: 80,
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

const TICKET_LOGO_PATH = '/icons/logo-mendoza-ticket.png';

/**
 * Convierte una imagen PNG monocromática en bytes ESC/POS GS v 0 (raster bit image)
 * centrada para impresoras térmicas Bluetooth de 80 mm.
 */
async function buildEscPosLogoBytes(
  imageUrl: string,
  targetWidthPx = 288,
): Promise<number[]> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return [];
  }

  return new Promise<number[]>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        // Ancho múltiplo de 8 píxeles para empaquetado 1-bit ESC/POS
        const width = Math.max(8, Math.floor(targetWidthPx / 8) * 8);
        const height = Math.max(8, Math.round((img.height / img.width) * width));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve([]);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const imgData = ctx.getImageData(0, 0, width, height).data;
        const widthBytes = width / 8;
        const bytes: number[] = [
          0x1b, 0x61, 0x01, // ESC a 1 (Centrar)
          0x1d, 0x76, 0x30, 0x00, // GS v 0 m=0 (Normal)
          widthBytes & 0xff,
          (widthBytes >> 8) & 0xff,
          height & 0xff,
          (height >> 8) & 0xff,
        ];

        for (let y = 0; y < height; y++) {
          for (let xb = 0; xb < widthBytes; xb++) {
            let byteVal = 0;
            for (let bit = 0; bit < 8; bit++) {
              const x = xb * 8 + bit;
              const idx = (y * width + x) * 4;
              const r = imgData[idx];
              const g = imgData[idx + 1];
              const b = imgData[idx + 2];
              const a = imgData[idx + 3];
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              if (a > 128 && lum < 170) {
                byteVal |= 1 << (7 - bit);
              }
            }
            bytes.push(byteVal);
          }
        }

        bytes.push(0x0a); // Salto de línea tras el logo
        bytes.push(0x1b, 0x61, 0x00); // ESC a 0 (Alinear izquierda)
        resolve(bytes);
      } catch {
        resolve([]);
      }
    };
    img.onerror = () => resolve([]);
    img.src = imageUrl;
  });
}

async function encodeEscPosWithLogoBase64(text: string, autoCut = true): Promise<string> {
  const bytes: number[] = [];
  // ESC @ (Reset) + ESC t 0 (ASCII)
  bytes.push(0x1b, 0x40, 0x1b, 0x74, 0x00);

  const logoBytes = await buildEscPosLogoBytes(TICKET_LOGO_PATH, 288);
  for (let i = 0; i < logoBytes.length; i++) {
    bytes.push(logoBytes[i]);
  }

  const clean = sanitizeEscPosText(text);
  for (let i = 0; i < clean.length; i++) {
    bytes.push(clean.charCodeAt(i) & 0xff);
  }

  bytes.push(0x0a, 0x0a, 0x0a, 0x0a);
  if (autoCut) {
    bytes.push(0x1d, 0x56, 0x42, 0x00);
  }

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Imprime un texto formateado ESC/POS con el logo oficial monocromático:
 * - En Android APK: envía logo raster GS v 0 + texto vía Bluetooth SPP.
 * - En navegador Web: abre vista previa térmica limpia con el logo arriba.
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
    const dataBase64 = await encodeEscPosWithLogoBase64(text, cfg.autoCut);
    const copies = Math.max(1, Math.min(3, cfg.copies || 1));
    for (let i = 0; i < copies; i++) {
      await BluetoothPrinter.printRaw({
        address: cfg.printerAddress,
        dataBase64,
      });
    }
    return { mode: 'bluetooth', paperWidthMm: cfg.paperWidthMm };
  }

  // Vista previa térmica limpia en navegador PC / Web con logo monocromático
  const win = window.open('', '_blank', 'width=420,height=760');
  if (!win) {
    throw new Error('El navegador bloqueó la ventana de impresión. Permite pop-ups e intenta de nuevo.');
  }
  const pageWidthCss = '80mm';
  const fontSizeCss = '8.8px';
  const logoUrl = `${window.location.origin}${TICKET_LOGO_PATH}`;
  win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Ticket 80mm - Agroinversiones Mendoza E.I.R.L.</title>
    <style>
      @page { size: ${pageWidthCss} auto; margin: 0; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #f3efe6;
      }
      body {
        padding: 10px;
      }
      .ticket-wrap {
        width: 74mm;
        max-width: 100%;
        background: #ffffff;
        padding: 3mm 2.5mm;
        margin: 0 auto;
        box-shadow: 0 4px 18px rgba(0, 0, 0, 0.14);
        border-radius: 4px;
        page-break-inside: avoid;
      }
      .ticket-logo {
        display: block;
        width: 24mm;
        max-width: 100%;
        height: auto;
        margin: 0 auto 2mm;
      }
      pre.ticket {
        width: 100%;
        margin: 0;
        font-family: 'Courier New', Courier, monospace;
        font-size: ${fontSizeCss};
        font-weight: 500;
        line-height: 1.28;
        white-space: pre;
        text-align: left;
        color: #000000;
      }
      @media print {
        html, body {
          background: #ffffff;
          padding: 0;
          margin: 0;
        }
        .ticket-wrap {
          width: 74mm;
          max-width: 100%;
          margin: 0 auto;
          padding: 2mm 2mm;
          box-shadow: none;
          border-radius: 0;
        }
      }
    </style>
  </head>
  <body>
    <div class="ticket-wrap">
      <img id="tlogo" class="ticket-logo" src="${logoUrl}" alt="Agroinversiones Mendoza E.I.R.L." />
      <pre class="ticket">${text.replace(/</g, '&lt;')}</pre>
    </div>
    <script>
      function doPrint() {
        setTimeout(function() { window.print(); window.close(); }, 120);
      }
      var img = document.getElementById('tlogo');
      if (img && !img.complete) {
        img.onload = doPrint;
        img.onerror = doPrint;
      } else {
        doPrint();
      }
    </script>
  </body>
</html>`);
  win.document.close();
  win.focus();

  return { mode: 'browser', paperWidthMm: cfg.paperWidthMm };
}
