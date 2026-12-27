import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  numeric,
  integer,
  smallint,
  timestamp,
  jsonb,
  primaryKey,
} from 'drizzle-orm/pg-core';

// 1. categoria
export const categoria = pgTable('categoria', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigo: varchar('codigo', { length: 30 }).notNull().unique(),
  nombre: varchar('nombre', { length: 100 }).notNull(),
  descripcion: text('descripcion'),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 2. producto
export const producto = pgTable('producto', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigoInterno: varchar('codigo_interno', { length: 30 }).notNull().unique(),
  codigoBarras: varchar('codigo_barras', { length: 50 }),
  nombre: varchar('nombre', { length: 150 }).notNull(),
  descripcion: text('descripcion'),
  categoriaId: uuid('categoria_id').notNull().references(() => categoria.id),
  unidadBase: varchar('unidad_base', { length: 20 }).notNull(),
  stockMinimo: numeric('stock_minimo', { precision: 14, scale: 3 }).notNull().default('10'),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 3. presentacion
export const presentacion = pgTable('presentacion', {
  id: uuid('id').defaultRandom().primaryKey(),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  nombre: varchar('nombre', { length: 50 }).notNull(),
  factor: numeric('factor', { precision: 12, scale: 3 }).notNull(),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 4. usuario
export const usuario = pgTable('usuario', {
  id: uuid('id').defaultRandom().primaryKey(),
  username: varchar('username', { length: 50 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  nombreCompleto: varchar('nombre_completo', { length: 150 }).notNull(),
  email: varchar('email', { length: 100 }),
  rol: varchar('rol', { length: 30 }).notNull(),
  tokenVersion: integer('token_version').notNull().default(1),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 5. vehiculo
export const vehiculo = pgTable('vehiculo', {
  id: uuid('id').defaultRandom().primaryKey(),
  placa: varchar('placa', { length: 20 }).notNull().unique(),
  marca: varchar('marca', { length: 50 }),
  modelo: varchar('modelo', { length: 50 }),
  tipoVehiculo: varchar('tipo_vehiculo', { length: 50 }).default('CAMIONETA'),
  capacidadKg: numeric('capacidad_kg', { precision: 12, scale: 2 }),
  capacidadVolumen: numeric('capacidad_volumen', { precision: 12, scale: 2 }),
  conductorHabitualId: uuid('conductor_habitual_id').references(() => usuario.id),
  activo: boolean('activo').notNull().default(true),
  observaciones: text('observaciones'),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 6. ubicacion
export const ubicacion = pgTable('ubicacion', {
  id: uuid('id').defaultRandom().primaryKey(),
  tipo: varchar('tipo', { length: 15 }).notNull(),
  padreId: uuid('padre_id'),
  codigo: varchar('codigo', { length: 30 }).notNull().unique(),
  nombre: varchar('nombre', { length: 100 }).notNull(),
  vehiculoId: uuid('vehiculo_id').references(() => vehiculo.id),
  trabajadorId: uuid('trabajador_id').references(() => usuario.id),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 7. lista_precio
export const listaPrecio = pgTable('lista_precio', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigo: varchar('codigo', { length: 30 }).notNull().unique(),
  nombre: varchar('nombre', { length: 100 }).notNull(),
  descripcion: text('descripcion'),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 8. precio_producto
export const precioProducto = pgTable('precio_producto', {
  id: uuid('id').defaultRandom().primaryKey(),
  listaPrecioId: uuid('lista_precio_id').notNull().references(() => listaPrecio.id),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  precio: numeric('precio', { precision: 14, scale: 4 }).notNull(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 9. cliente
export const cliente = pgTable('cliente', {
  id: uuid('id').defaultRandom().primaryKey(),
  tipoDocumento: varchar('tipo_documento', { length: 10 }).notNull().default('DNI'),
  numeroDocumento: varchar('numero_documento', { length: 20 }).notNull(),
  razonSocial: varchar('razon_social', { length: 200 }).notNull(),
  direccion: varchar('direccion', { length: 250 }),
  telefono: varchar('telefono', { length: 30 }),
  email: varchar('email', { length: 100 }),
  listaPrecioId: uuid('lista_precio_id').notNull().references(() => listaPrecio.id),
  activo: boolean('activo').notNull().default(true),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 10. stock_saldo
export const stockSaldo = pgTable(
  'stock_saldo',
  {
    productoId: uuid('producto_id').notNull().references(() => producto.id),
    ubicacionId: uuid('ubicacion_id').notNull().references(() => ubicacion.id),
    cantidadFisica: numeric('cantidad_fisica', { precision: 14, scale: 3 }).notNull().default('0'),
    cantidadReservada: numeric('cantidad_reservada', { precision: 14, scale: 3 }).notNull().default('0'),
    actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.productoId, table.ubicacionId] })],
);

// 11. movimiento_kardex (APPEND-ONLY)
export const movimientoKardex = pgTable('movimiento_kardex', {
  id: uuid('id').primaryKey(),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  ubicacionId: uuid('ubicacion_id').notNull().references(() => ubicacion.id),
  tipo: varchar('tipo', { length: 30 }).notNull(),
  cantidadBase: numeric('cantidad_base', { precision: 14, scale: 3 }).notNull(),
  costoUnitario: numeric('costo_unitario', { precision: 14, scale: 4 }),
  documentoTipo: varchar('documento_tipo', { length: 30 }),
  documentoId: uuid('documento_id'),
  movimientoRefId: uuid('movimiento_ref_id'),
  loteId: uuid('lote_id'),
  motivo: varchar('motivo', { length: 250 }),
  usuarioId: uuid('usuario_id').notNull().references(() => usuario.id),
  dispositivoId: uuid('dispositivo_id'),
  fechaOperacion: timestamp('fecha_operacion', { withTimezone: true }).notNull(),
  fechaRegistro: timestamp('fecha_registro', { withTimezone: true }).notNull().defaultNow(),
});

// 12. proforma
export const proforma = pgTable('proforma', {
  id: uuid('id').defaultRandom().primaryKey(),
  numero: varchar('numero', { length: 20 }).notNull().unique(),
  clienteId: uuid('cliente_id').notNull().references(() => cliente.id),
  listaPrecioId: uuid('lista_precio_id').notNull().references(() => listaPrecio.id),
  ubicacionId: uuid('ubicacion_id').notNull().references(() => ubicacion.id),
  estado: varchar('estado', { length: 15 }).notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 4 }).notNull().default('0'),
  igv: numeric('igv', { precision: 14, scale: 4 }).notNull().default('0'),
  total: numeric('total', { precision: 14, scale: 4 }).notNull().default('0'),
  observaciones: text('observaciones'),
  creadoPor: uuid('creado_por').notNull().references(() => usuario.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 13. proforma_detalle
export const proformaDetalle = pgTable('proforma_detalle', {
  id: uuid('id').defaultRandom().primaryKey(),
  proformaId: uuid('proforma_id').notNull().references(() => proforma.id),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  presentacionId: uuid('presentacion_id').references(() => presentacion.id),
  cantidadPresentacion: numeric('cantidad_presentacion', { precision: 12, scale: 3 }).notNull().default('0'),
  cantidadUnidadesSueltas: numeric('cantidad_unidades_sueltas', { precision: 12, scale: 3 }).notNull().default('0'),
  cantidadTotalBase: numeric('cantidad_total_base', { precision: 14, scale: 3 }).notNull(),
  precioUnitarioBase: numeric('precio_unitario_base', { precision: 14, scale: 4 }).notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 4 }).notNull(),
});

// 14. carga_distribucion
export const cargaDistribucion = pgTable('carga_distribucion', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigo: varchar('codigo', { length: 30 }).notNull().unique(),
  almacenOrigenId: uuid('almacen_origen_id').notNull().references(() => ubicacion.id),
  vehiculoId: uuid('vehiculo_id').notNull().references(() => vehiculo.id),
  trabajadorId: uuid('trabajador_id').notNull().references(() => usuario.id),
  bodegaMovilId: uuid('bodega_movil_id').notNull().references(() => ubicacion.id),
  estado: varchar('estado', { length: 20 }).notNull().default('PENDIENTE'),
  fechaSalida: timestamp('fecha_salida', { withTimezone: true }).notNull().defaultNow(),
  fechaCierre: timestamp('fecha_cierre', { withTimezone: true }),
  observaciones: text('observaciones'),
  creadoPor: uuid('creado_por').notNull().references(() => usuario.id),
  despachadoPor: uuid('despachado_por').references(() => usuario.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 15. carga_detalle
export const cargaDetalle = pgTable('carga_detalle', {
  id: uuid('id').defaultRandom().primaryKey(),
  cargaDistribucionId: uuid('carga_distribucion_id').notNull().references(() => cargaDistribucion.id),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  presentacionId: uuid('presentacion_id').references(() => presentacion.id),
  cantidadPresentacion: numeric('cantidad_presentacion', { precision: 12, scale: 3 }).notNull().default('0'),
  cantidadUnidadesSueltas: numeric('cantidad_unidades_sueltas', { precision: 12, scale: 3 }).notNull().default('0'),
  cantidadTotalBase: numeric('cantidad_total_base', { precision: 14, scale: 3 }).notNull(),
  observaciones: text('observaciones'),
});

// 16. liquidacion
export const liquidacion = pgTable('liquidacion', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigo: varchar('codigo', { length: 30 }).notNull().unique(),
  cargaDistribucionId: uuid('carga_distribucion_id').notNull().unique().references(() => cargaDistribucion.id),
  fechaLiquidacion: timestamp('fecha_liquidacion', { withTimezone: true }).notNull().defaultNow(),
  usuarioLiquidadorId: uuid('usuario_liquidador_id').notNull().references(() => usuario.id),
  totalVendido: numeric('total_vendido', { precision: 14, scale: 2 }).notNull().default('0'),
  totalCobrado: numeric('total_cobrado', { precision: 14, scale: 2 }).notNull().default('0'),
  diferenciaDinero: numeric('diferencia_dinero', { precision: 14, scale: 2 }).notNull().default('0'),
  estado: varchar('estado', { length: 20 }).notNull(),
  observaciones: text('observaciones'),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 17. liquidacion_detalle
export const liquidacionDetalle = pgTable('liquidacion_detalle', {
  id: uuid('id').defaultRandom().primaryKey(),
  liquidacionId: uuid('liquidacion_id').notNull().references(() => liquidacion.id),
  productoId: uuid('producto_id').notNull().references(() => producto.id),
  presentacionId: uuid('presentacion_id').references(() => presentacion.id),
  cantidadCargada: numeric('cantidad_cargada', { precision: 14, scale: 3 }).notNull(),
  cantidadVendida: numeric('cantidad_vendida', { precision: 14, scale: 3 }).notNull(),
  cantidadRetornada: numeric('cantidad_retornada', { precision: 14, scale: 3 }).notNull(),
  diferencia: numeric('diferencia', { precision: 14, scale: 3 }).notNull().default('0'),
  justificacion: text('justificacion'),
  precioUnitarioPromedio: numeric('precio_unitario_promedio', { precision: 14, scale: 4 }).notNull().default('0'),
  subtotalVendido: numeric('subtotal_vendido', { precision: 14, scale: 2 }).notNull().default('0'),
});

// 18. dispositivo_movil
export const dispositivoMovil = pgTable('dispositivo_movil', {
  id: uuid('id').defaultRandom().primaryKey(),
  codigoDispositivo: varchar('codigo_dispositivo', { length: 50 }).notNull().unique(),
  modelo: varchar('modelo', { length: 100 }),
  sistemaOperativo: varchar('sistema_operativo', { length: 50 }).default('Android'),
  versionApp: varchar('version_app', { length: 20 }).default('2.0.0'),
  trabajadorId: uuid('trabajador_id').references(() => usuario.id),
  activo: boolean('activo').notNull().default(true),
  autorizado: boolean('autorizado').notNull().default(true),
  ultimaSincronizacion: timestamp('ultima_sincronizacion', { withTimezone: true }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 19. operacion_sincronizada
export const operacionSincronizada = pgTable('operacion_sincronizada', {
  id: uuid('id').primaryKey(),
  dispositivoId: uuid('dispositivo_id').notNull().references(() => dispositivoMovil.id),
  usuarioId: uuid('usuario_id').notNull().references(() => usuario.id),
  cargaDistribucionId: uuid('carga_distribucion_id').references(() => cargaDistribucion.id),
  tipoOperacion: varchar('tipo_operacion', { length: 30 }).notNull(),
  estadoSync: varchar('estado_sync', { length: 30 }).notNull().default('RECIBIDA'),
  datosOperacion: jsonb('datos_operacion').notNull(),
  motivoObservacion: text('motivo_observacion'),
  fechaOperacion: timestamp('fecha_operacion', { withTimezone: true }).notNull(),
  fechaRegistro: timestamp('fecha_registro', { withTimezone: true }).notNull().defaultNow(),
  ipOrigen: varchar('ip_origen', { length: 45 }),
  usuarioResolutorId: uuid('usuario_resolutor_id').references(() => usuario.id),
  fechaResolucion: timestamp('fecha_resolucion', { withTimezone: true }),
  notaResolucion: text('nota_resolucion'),
  movimientoAjusteId: uuid('movimiento_ajuste_id').references(() => movimientoKardex.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 20. auditoria (APPEND-ONLY)
export const auditoria = pgTable('auditoria', {
  id: uuid('id').defaultRandom().primaryKey(),
  entidad: varchar('entidad', { length: 50 }).notNull(),
  registroId: uuid('registro_id').notNull(),
  accion: varchar('accion', { length: 20 }).notNull(),
  valorAnterior: jsonb('valor_anterior'),
  valorNuevo: jsonb('valor_nuevo'),
  usuarioId: uuid('usuario_id').references(() => usuario.id),
  dispositivoId: uuid('dispositivo_id'),
  ipOrigen: varchar('ip_origen', { length: 45 }),
  fecha: timestamp('fecha', { withTimezone: true }).notNull().defaultNow(),
});

// 21. configuracion_empresa (Singleton id=1)
export const configuracionEmpresa = pgTable('configuracion_empresa', {
  id: smallint('id').primaryKey().default(1),
  ruc: varchar('ruc', { length: 11 }).notNull(),
  razonSocial: varchar('razon_social', { length: 200 }).notNull(),
  nombreComercial: varchar('nombre_comercial', { length: 150 }),
  direccion: varchar('direccion', { length: 250 }),
  telefono: varchar('telefono', { length: 30 }),
  email: varchar('email', { length: 100 }),
  logoUrl: text('logo_url'),
  monedaSimbolo: varchar('moneda_simbolo', { length: 5 }).notNull().default('S/'),
  monedaCodigo: varchar('moneda_codigo', { length: 5 }).notNull().default('PEN'),
  igvPorcentaje: numeric('igv_porcentaje', { precision: 5, scale: 2 }).notNull().default('18.00'),
  actualizadoPor: uuid('actualizado_por').references(() => usuario.id),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
});

// 22. abono_credito (RF-087: Cobros y abonos de ventas a crédito en ruta)
export const abonoCredito = pgTable('abono_credito', {
  id: uuid('id').defaultRandom().primaryKey(),
  operacionId: uuid('operacion_id').notNull().references(() => operacionSincronizada.id),
  clienteId: uuid('cliente_id').references(() => cliente.id),
  monto: numeric('monto', { precision: 14, scale: 2 }).notNull(),
  metodoPago: varchar('metodo_pago', { length: 30 }).notNull().default('EFECTIVO'),
  referencia: varchar('referencia', { length: 100 }),
  observaciones: text('observaciones'),
  registradoPor: uuid('registrado_por').notNull().references(() => usuario.id),
  fechaPago: timestamp('fecha_pago', { withTimezone: true }).notNull().defaultNow(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
});
