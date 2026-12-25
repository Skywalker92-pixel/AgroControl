package com.agrocontrol.pro;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Plugin nativo Android para tiqueteras térmicas Bluetooth Classic (SPP / ESC-POS 58mm y 80mm).
 * Compatible con Android 8 a Android 15 (incluye permisos BLUETOOTH_CONNECT en tiempo de ejecución).
 */
@CapacitorPlugin(
    name = "BluetoothPrinter",
    permissions = {
        @Permission(
            alias = "bluetooth",
            strings = {
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN
            }
        )
    }
)
public class BluetoothPrinterPlugin extends Plugin {
    private static final UUID SPP_UUID =
        UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager manager =
            (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager != null ? manager.getAdapter() : BluetoothAdapter.getDefaultAdapter();
    }

    private boolean needsRuntimeBluetoothPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    @PluginMethod
    public void listBondedDevices(PluginCall call) {
        if (needsRuntimeBluetoothPermission()) {
            requestPermissionForAlias("bluetooth", call, "listBondedCallback");
            return;
        }
        executeListBonded(call);
    }

    @PermissionCallback
    private void listBondedCallback(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Permiso de Bluetooth denegado. Actívalo en Ajustes de Android.");
            return;
        }
        executeListBonded(call);
    }

    @SuppressLint("MissingPermission")
    private void executeListBonded(PluginCall call) {
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Este dispositivo no cuenta con Bluetooth.");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("El Bluetooth está apagado. Actívalo e intenta nuevamente.");
            return;
        }

        JSArray devicesArray = new JSArray();
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice device : bonded) {
                JSObject item = new JSObject();
                item.put("name", device.getName() != null ? device.getName() : "Impresora Bluetooth");
                item.put("address", device.getAddress());
                devicesArray.put(item);
            }
        }

        JSObject result = new JSObject();
        result.put("devices", devicesArray);
        call.resolve(result);
    }

    @PluginMethod
    public void printRaw(PluginCall call) {
        if (needsRuntimeBluetoothPermission()) {
            requestPermissionForAlias("bluetooth", call, "printRawCallback");
            return;
        }
        executePrintRaw(call);
    }

    @PermissionCallback
    private void printRawCallback(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) {
            call.reject("Permiso de Bluetooth denegado. Actívalo en Ajustes de Android.");
            return;
        }
        executePrintRaw(call);
    }

    @SuppressLint("MissingPermission")
    private void executePrintRaw(PluginCall call) {
        String address = call.getString("address");
        String dataBase64 = call.getString("dataBase64");

        if (address == null || address.trim().isEmpty()) {
            call.reject("Dirección MAC de impresora requerida.");
            return;
        }
        if (dataBase64 == null || dataBase64.isEmpty()) {
            call.reject("Contenido ESC/POS vacío.");
            return;
        }

        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Activa el Bluetooth antes de imprimir.");
            return;
        }

        byte[] payload;
        try {
            payload = Base64.decode(dataBase64, Base64.DEFAULT);
        } catch (IllegalArgumentException ex) {
            call.reject("Error al decodificar los bytes ESC/POS.");
            return;
        }

        executor.execute(() -> {
            BluetoothSocket socket = null;
            try {
                BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                adapter.cancelDiscovery();
                socket.connect();

                OutputStream out = socket.getOutputStream();
                out.write(payload);
                out.flush();
                Thread.sleep(250);

                JSObject res = new JSObject();
                res.put("printed", true);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject(
                    "No se pudo imprimir en la tiquetera (" + ex.getMessage() + "). Verifica que esté encendida y cerca."
                );
            } finally {
                if (socket != null) {
                    try {
                        socket.close();
                    } catch (Exception ignored) {
                    }
                }
            }
        });
    }
}
