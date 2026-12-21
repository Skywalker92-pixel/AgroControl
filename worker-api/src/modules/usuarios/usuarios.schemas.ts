import { z } from 'zod';
import { ROLES, type RolUsuario } from '../../types/env';

export const ROL_USUARIO_VALUES = [
  ROLES.ADMINISTRADOR_PROPIETARIO,
  ROLES.ADMINISTRADOR_SECUNDARIO,
  ROLES.OPERADOR_ALMACEN,
  ROLES.VENDEDOR,
] as const satisfies readonly RolUsuario[];

const optionalEmailSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z
    .string({ error: 'El correo electrónico debe ser una cadena de texto.' })
    .trim()
    .email('El formato de correo electrónico no es válido.')
    .max(100, 'El correo electrónico no debe exceder 100 caracteres.')
    .nullable()
    .optional(),
);

export const crearUsuarioSchema = z.object({
  username: z
    .string({ error: 'El nombre de usuario debe ser una cadena de texto.' })
    .trim()
    .min(3, 'El nombre de usuario debe tener al menos 3 caracteres.')
    .max(50, 'El nombre de usuario no debe exceder 50 caracteres.'),
  password: z
    .string({ error: 'La contraseña debe ser una cadena de texto.' })
    .min(6, 'La contraseña debe tener al menos 6 caracteres.')
    .max(128, 'La contraseña no debe exceder 128 caracteres.'),
  nombre_completo: z
    .string({ error: 'El nombre completo debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre completo es obligatorio.')
    .max(150, 'El nombre completo no debe exceder 150 caracteres.'),
  email: optionalEmailSchema,
  rol: z.enum(ROL_USUARIO_VALUES, {
    error: 'El rol especificado no es válido.',
  }),
});

export const actualizarUsuarioSchema = z.object({
  nombre_completo: z
    .string({ error: 'El nombre completo debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre completo no puede estar vacío.')
    .max(150, 'El nombre completo no debe exceder 150 caracteres.')
    .optional(),
  email: optionalEmailSchema,
});

export const cambiarRolSchema = z.object({
  rol: z.enum(ROL_USUARIO_VALUES, {
    error: 'El rol especificado no es válido.',
  }),
});

export const cambiarEstadoUsuarioSchema = z.object({
  activo: z.boolean({ error: 'El estado activo debe ser un valor booleano.' }),
});

export const resetPasswordSchema = z.object({
  password: z
    .string({ error: 'La nueva contraseña debe ser una cadena de texto.' })
    .min(6, 'La contraseña debe tener al menos 6 caracteres.')
    .max(128, 'La contraseña no debe exceder 128 caracteres.'),
});
