import { z } from 'zod';
import { pgUuidSchema } from '../../middleware/validate';

export const TIPOS_UBICACION_ALMACEN_CREACION = ['ALMACEN', 'ZONA'] as const;
export const TIPOS_UBICACION_TODOS = ['ALMACEN', 'ZONA', 'BODEGA_MOVIL'] as const;

export type TipoUbicacion = (typeof TIPOS_UBICACION_TODOS)[number];

const optionalUuidPreprocessor = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  pgUuidSchema('El identificador padre debe ser un UUID válido.').nullable().optional(),
);

export const listarAlmacenesQuerySchema = z.object({
  tipo: z.enum(TIPOS_UBICACION_TODOS, { error: 'Tipo de ubicación inválido.' }).optional(),
  padreId: pgUuidSchema('padreId debe ser un UUID válido.').optional(),
  padre_id: pgUuidSchema('padre_id debe ser un UUID válido.').optional(),
  soloActivos: z.enum(['true', 'false']).optional(),
});

export const crearUbicacionSchema = z.object({
  tipo: z.enum(TIPOS_UBICACION_ALMACEN_CREACION, {
    error: 'El tipo de ubicación debe ser ALMACEN o ZONA.',
  }),
  codigo: z
    .string({ error: 'El código debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El código de ubicación es obligatorio.')
    .max(30, 'El código no debe exceder los 30 caracteres.'),
  nombre: z
    .string({ error: 'El nombre debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre de la ubicación es obligatorio.')
    .max(100, 'El nombre no debe exceder los 100 caracteres.'),
  padre_id: optionalUuidPreprocessor,
});

export const actualizarUbicacionSchema = z.object({
  codigo: z
    .string({ error: 'El código debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El código no puede estar vacío.')
    .max(30, 'El código no debe exceder los 30 caracteres.')
    .optional(),
  nombre: z
    .string({ error: 'El nombre debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre no puede estar vacío.')
    .max(100, 'El nombre no debe exceder los 100 caracteres.')
    .optional(),
  padre_id: optionalUuidPreprocessor,
  activo: z
    .boolean({ error: 'El estado activo debe ser un valor booleano.' })
    .optional(),
});
