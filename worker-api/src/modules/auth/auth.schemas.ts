import { z } from 'zod';

export const loginSchema = z.object({
  username: z
    .string({ error: 'El nombre de usuario debe ser una cadena de texto.' })
    .trim()
    .min(1, 'El nombre de usuario es obligatorio.')
    .max(50, 'El nombre de usuario no debe exceder 50 caracteres.'),
  password: z
    .string({ error: 'La contraseña debe ser una cadena de texto.' })
    .min(1, 'La contraseña es obligatoria.')
    .max(128, 'La contraseña excede la longitud permitida.'),
});

export const cambiarPasswordPropioSchema = z
  .object({
    password_actual: z
      .string({ error: 'La contraseña actual debe ser una cadena de texto.' })
      .min(1, 'La contraseña actual es obligatoria.'),
    password_nueva: z
      .string({ error: 'La nueva contraseña debe ser una cadena de texto.' })
      .min(6, 'La nueva contraseña debe tener al menos 6 caracteres.')
      .max(128, 'La nueva contraseña no debe exceder 128 caracteres.'),
  })
  .refine((data) => data.password_actual !== data.password_nueva, {
    message: 'La nueva contraseña debe ser diferente a la contraseña actual.',
    path: ['password_nueva'],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type CambiarPasswordPropioInput = z.infer<typeof cambiarPasswordPropioSchema>;
