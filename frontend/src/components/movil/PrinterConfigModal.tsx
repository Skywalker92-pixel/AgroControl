import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Printer,
  RefreshCw,
  Scissors,
  X,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BluetoothDeviceInfo,
  buildTestPageText,
  isNativeAndroid,
  listPairedBluetoothPrinters,
  loadPrinterConfig,
  PaperWidthMm,
  printThermalText,
  savePrinterConfig,
  ThermalPrinterConfig,
} from '../../lib/thermalPrinter';

interface PrinterConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrinterConfigModal: React.FC<PrinterConfigModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [config, setConfig] = useState<ThermalPrinterConfig>({
    paperWidthMm: 80,
    printerName: '',
    printerAddress: '',
    autoCut: true,
    copies: 1,
  });
  const [devices, setDevices] = useState<BluetoothDeviceInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nativeAndroid = isNativeAndroid();

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    loadPrinterConfig().then(setConfig);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleScanDevices = async () => {
    setError(null);
    setScanning(true);
    try {
      const list = await listPairedBluetoothPrinters();
      setDevices(list);
      if (list.length === 0) {
        setError(
          'No se encontraron impresoras emparejadas. Primero vincula tu tiquetera en Ajustes → Bluetooth de Android.',
        );
      }
    } catch (e: any) {
      setError(e?.message || 'No se pudo consultar dispositivos Bluetooth.');
    } finally {
      setScanning(false);
    }
  };

  const handleSelectPaper = async (mm: PaperWidthMm) => {
    const updated = await savePrinterConfig({ ...config, paperWidthMm: mm });
    setConfig(updated);
    toast.success(`Formato configurado en ${mm}mm (${mm === 80 ? '48' : '32'} columnas).`);
  };

  const handleToggleAutoCut = async () => {
    const updated = await savePrinterConfig({ ...config, autoCut: !config.autoCut });
    setConfig(updated);
  };

  const handleSelectCopies = async (copies: number) => {
    const updated = await savePrinterConfig({ ...config, copies });
    setConfig(updated);
  };

  const handleSelectDevice = async (dev: BluetoothDeviceInfo) => {
    const updated = await savePrinterConfig({
      ...config,
      printerName: dev.name,
      printerAddress: dev.address,
    });
    setConfig(updated);
    toast.success(`Tiquetera seleccionada: ${dev.name}`);
  };

  const handleTestPrint = async () => {
    setError(null);
    setPrinting(true);
    try {
      const text = buildTestPageText(config.paperWidthMm);
      const res = await printThermalText(text, config);
      toast.success(
        res.mode === 'bluetooth'
          ? `Ticket de prueba (${res.paperWidthMm}mm) enviado por Bluetooth.`
          : `Vista previa de impresión (${res.paperWidthMm}mm) abierta.`,
      );
    } catch (e: any) {
      setError(e?.message || 'Error al imprimir ticket de prueba.');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="printer-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 movil-backdrop-enter"
    >
      <div className="bg-white border border-[#ECE8DF] rounded-3xl w-full max-w-md shadow-2xl overflow-hidden text-[#0F291E] movil-sheet-enter">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-r from-[#0E3F24] to-[#1D7544]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white">
              <Printer className="w-5 h-5 !text-white" />
            </div>
            <div>
              <h3 id="printer-modal-title" className="text-sm font-black !text-white">
                Tiquetera Térmica Bluetooth
              </h3>
              <p className="text-xs text-[#CBE6D6]">
                Ancho de hoja configurable (80mm / 58mm)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración de impresora"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/15"
          >
            <X className="w-5 h-5 !text-white" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-700/60 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Selector de Ancho de Papel */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
              Ancho de Hoja Térmica
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectPaper(80)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  config.paperWidthMm === 80
                    ? 'bg-emerald-600/20 border-emerald-500 text-white shadow-sm'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black">80 mm</span>
                  {config.paperWidthMm === 80 && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Preferido · 48 columnas
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectPaper(58)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  config.paperWidthMm === 58
                    ? 'bg-emerald-600/20 border-emerald-500 text-white shadow-sm'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black">58 mm</span>
                  {config.paperWidthMm === 58 && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Compacto · 32 columnas
                </p>
              </button>
            </div>
          </div>

          {/* 2. Corte automático y copias */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleToggleAutoCut}
              className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                config.autoCut
                  ? 'bg-slate-800 border-emerald-500/60 text-emerald-300'
                  : 'bg-slate-800/50 border-slate-700 text-slate-400'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5" />
                Corte auto
              </span>
              <span>{config.autoCut ? 'SÍ' : 'NO'}</span>
            </button>

            <div className="p-2.5 rounded-xl border border-slate-700 bg-slate-800/60 flex items-center justify-between text-xs">
              <span className="text-slate-400 font-semibold">Copias:</span>
              <div className="flex items-center gap-1">
                {[1, 2].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleSelectCopies(n)}
                    className={`px-2 py-0.5 rounded font-bold ${
                      config.copies === n
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 3. Selección de Tiquetera Bluetooth (Android APK) */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                <Bluetooth className="w-4 h-4 text-sky-400" />
                Impresora Bluetooth
              </span>
              {nativeAndroid && (
                <button
                  type="button"
                  onClick={handleScanDevices}
                  disabled={scanning}
                  className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${scanning ? 'animate-spin' : ''}`} />
                  {scanning ? 'Buscando...' : 'Buscar emparejadas'}
                </button>
              )}
            </div>

            {!nativeAndroid ? (
              <p className="text-[11px] text-amber-300/90 leading-relaxed">
                Estás en modo navegador Web. Al imprimir se usará la vista térmica de{' '}
                <strong>{config.paperWidthMm}mm</strong>. Instala el archivo{' '}
                <strong>AgroControl-Pro.apk</strong> en Android para conexión Bluetooth directa.
              </p>
            ) : (
              <>
                {config.printerAddress ? (
                  <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-700/50 text-xs flex items-center justify-between">
                    <div>
                      <p className="font-bold text-emerald-300">{config.printerName}</p>
                      <p className="text-[11px] text-slate-400 font-mono">
                        {config.printerAddress}
                      </p>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    Empareja tu tiquetera en Ajustes → Bluetooth de Android y luego pulsa{' '}
                    <strong>Buscar emparejadas</strong>.
                  </p>
                )}

                {devices.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                    {devices.map((d) => (
                      <button
                        key={d.address}
                        type="button"
                        onClick={() => handleSelectDevice(d)}
                        className={`w-full px-3 py-2 rounded-lg text-left text-xs border flex items-center justify-between transition-colors ${
                          config.printerAddress === d.address
                            ? 'bg-emerald-900/40 border-emerald-500 text-white'
                            : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        <div>
                          <div className="font-bold">{d.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono">{d.address}</div>
                        </div>
                        <span className="text-[11px] font-bold text-emerald-400">Elegir</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#FBF8F1] border-t border-[#ECE8DF] flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={printing}
            className="movil-btn-primary flex-1 min-h-[44px] py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-[0.98] transition-transform"
          >
            <Printer className="w-4 h-4" />
            {printing ? 'Imprimiendo...' : `Imprimir Prueba (${config.paperWidthMm}mm)`}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] py-2.5 px-4 rounded-xl bg-white border border-[#DCD6C9] hover:bg-[#F4F1EA] text-[#0F291E] font-bold text-xs"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
