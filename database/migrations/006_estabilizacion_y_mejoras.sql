-- ==============================================================================
-- AGROCONTROL PRO - MIGRACIÓN 006: ESTABILIZACIÓN, SEGURIDAD Y CLOUDFLARE/NEON
-- Archivo: 006_estabilizacion_y_mejoras.sql
-- Idempotente y compatible con Neon PostgreSQL 15/16
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. CORREGIR CHECK CONSTRAINTS ROTOS (operacion_sincronizada y movimiento_kardex)
-- ------------------------------------------------------------------------------
ALTER TABLE operacion_sincronizada
    DROP CONSTRAINT IF EXISTS operacion_sincronizada_tipo_operacion_check;

ALTER TABLE operacion_sincronizada
    ADD CONSTRAINT operacion_sincronizada_tipo_operacion_check
    CHECK (tipo_operacion IN (
        'VENTA',
        'COBRO',
        'DEVOLUCION',
        'SOBRANTE',
        'PEDIDO',
        'CLIENTE_NUEVO'
    ));

ALTER TABLE movimiento_kardex
    DROP CONSTRAINT IF EXISTS movimiento_kardex_tipo_check;

ALTER TABLE movimiento_kardex
    ADD CONSTRAINT movimiento_kardex_tipo_check
    CHECK (tipo IN (
        'ENTRADA',
        'ENTRADA_COMPRA',
        'INVENTARIO_INICIAL',
        'SALIDA',
        'TRASLADO_SALIDA',
        'TRASLADO_ENTRADA',
        'AJUSTE',
        'ASIGNACION_DISTRIBUCION',
        'VENTA_RUTA',
        'DEVOLUCION_RUTA',
        'SOBRANTE_RUTA',
        'RETORNO_DISTRIBUCION',
        'ANULACION',
        'ANULACION_DESPACHO'
    ));

-- ------------------------------------------------------------------------------
-- 2. REVOCACIÓN INMEDIATA DE SESIONES JWT (RF-003, RNF-010)
-- Al cambiar/resetear contraseña o desactivar usuario se incrementa token_version
-- ------------------------------------------------------------------------------
ALTER TABLE usuario
    ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

-- ------------------------------------------------------------------------------
-- 3. STOCK MÍNIMO CONFIGURABLE POR PRODUCTO (RF-023)
-- ------------------------------------------------------------------------------
ALTER TABLE producto
    ADD COLUMN IF NOT EXISTS stock_minimo NUMERIC(14,3) NOT NULL DEFAULT 10 CHECK (stock_minimo >= 0);

-- ------------------------------------------------------------------------------
-- 4. CONFIGURACIÓN DE EMPRESA (RF-122) — Elimina datos hardcodeados en JSX
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS configuracion_empresa (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    ruc VARCHAR(11) NOT NULL,
    razon_social VARCHAR(200) NOT NULL,
    nombre_comercial VARCHAR(150),
    direccion VARCHAR(250),
    telefono VARCHAR(30),
    email VARCHAR(100),
    logo_url TEXT,
    moneda_simbolo VARCHAR(5) NOT NULL DEFAULT 'S/',
    moneda_codigo VARCHAR(5) NOT NULL DEFAULT 'PEN',
    igv_porcentaje NUMERIC(5,2) NOT NULL DEFAULT 18.00 CHECK (igv_porcentaje >= 0 AND igv_porcentaje <= 100),
    actualizado_por UUID REFERENCES usuario(id) ON DELETE SET NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO configuracion_empresa (id, ruc, razon_social, nombre_comercial, direccion, telefono)
VALUES (1, '20608945123', 'AGROCONTROL DISTRIBUCIONES S.A.C.', 'AgroControl Pro', 'Ica, Perú', '')
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 5. TRIGGER DE INMUTABILIDAD PARA TABLA auditoria (RF-124, RNF-062)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_auditoria_immutable()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'VIOLACIÓN DE INVARIANTE: La tabla auditoria es de solo inserción. No se permiten UPDATE ni DELETE.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_no_update_delete_auditoria ON auditoria;
CREATE TRIGGER trg_no_update_delete_auditoria
BEFORE UPDATE OR DELETE ON auditoria
FOR EACH ROW EXECUTE FUNCTION trg_auditoria_immutable();

-- Ampliar acciones válidas de auditoria (incluye CAMBIO_PASSWORD, RESET_PASSWORD, RESOLUCION)
ALTER TABLE auditoria
    DROP CONSTRAINT IF EXISTS auditoria_accion_check;

ALTER TABLE auditoria
    ADD CONSTRAINT auditoria_accion_check
    CHECK (accion IN (
        'INSERT',
        'UPDATE',
        'DELETE',
        'ANULACION',
        'AJUSTE',
        'LOGIN',
        'LOGOUT',
        'CAMBIO_PASSWORD',
        'RESET_PASSWORD',
        'RESOLUCION'
    ));

-- ------------------------------------------------------------------------------
-- 6. TRIGGERS AUTOMÁTICOS PARA actualizado_en (Arregla Sync Incremental PULL)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_set_actualizado_en()
RETURNS TRIGGER AS $$
BEGIN
    NEW.actualizado_en = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'categoria',
        'producto',
        'presentacion',
        'ubicacion',
        'lista_precio',
        'precio_producto',
        'cliente',
        'usuario',
        'stock_saldo',
        'proforma',
        'vehiculo',
        'carga_distribucion',
        'liquidacion',
        'dispositivo_movil',
        'operacion_sincronizada',
        'configuracion_empresa'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_actualizado_en ON %I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_actualizado_en BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trg_set_actualizado_en();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 7. SECUENCIAS ATÓMICAS PARA CORRELATIVOS (Elimina colisiones P2002 bajo concurrencia)
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS seq_proforma_correlativo START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS seq_carga_correlativo START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS seq_liquidacion_correlativo START WITH 1 INCREMENT BY 1;

-- ------------------------------------------------------------------------------
-- 8. LIMPIEZA DE ÍNDICES REDUNDANTES SOBRE COLUMNAS YA UNIQUE
-- ------------------------------------------------------------------------------
DROP INDEX IF EXISTS ux_vehiculo_placa;
DROP INDEX IF EXISTS ix_liquidacion_carga;
DROP INDEX IF EXISTS ix_dispositivo_codigo;
