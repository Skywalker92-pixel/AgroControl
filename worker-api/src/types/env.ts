export const ROLES = {
  ADMINISTRADOR_PROPIETARIO: 'ADMINISTRADOR_PROPIETARIO',
  ADMINISTRADOR_SECUNDARIO: 'ADMINISTRADOR_SECUNDARIO',
  OPERADOR_ALMACEN: 'OPERADOR_ALMACEN',
  VENDEDOR: 'VENDEDOR',
} as const;

export type RolUsuario = (typeof ROLES)[keyof typeof ROLES];

export interface AuthUser {
  id: string;
  username: string;
  nombre_completo: string;
  rol: RolUsuario;
  token_version: number;
}

export interface EnvBindings {
  DATABASE_URL?: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN?: string;
  CORS_ORIGINS?: string;
  NODE_ENV?: string;
  DISPATCH_STOCK_DEDUCT_EVENT?: string;
  LOGIN_RATE_LIMIT_MAX?: string;
  HYPERDRIVE?: Hyperdrive;
  AGRO_KV?: KVNamespace;
  BACKUPS_R2?: R2Bucket;
  DEV_BACKUPS_KEY?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
}

export interface AppVariables {
  requestId: string;
  clientIp: string;
  user?: AuthUser;
}

export interface AppContext {
  Bindings: EnvBindings;
  Variables: AppVariables;
}
