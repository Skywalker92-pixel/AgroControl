# AgroControl Pro™
### *Plataforma Empresarial de Gestión Comercial, Logística en Ruta y Control de Inventarios para el Sector Agropecuario*

[![CI/CD Pipeline](https://github.com/Skywalker92-pixel/AgroControl/actions/workflows/ci.yml/badge.svg)](https://github.com/Skywalker92-pixel/AgroControl/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.0.0-emerald.svg?style=flat-square)](https://github.com/Skywalker92-pixel/AgroControl)
[![Edge API](https://img.shields.io/badge/API-Cloudflare%20Workers%20%2B%20Hono%205-f38020.svg?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Database](https://img.shields.io/badge/database-Neon%20PostgreSQL%20Serverless-00e599.svg?style=flat-square&logo=postgresql&logoColor=black)](https://neon.tech/)
[![Frontend](https://img.shields.io/badge/frontend-React%2018%20%2B%20Vite%206%20PWA-61dafb.svg?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Tests](https://img.shields.io/badge/tests-108%2F108%20Vitest%20Passing-22c55e.svg?style=flat-square)](https://vitest.dev/)

---

## 🌟 La Solución Definitiva para la Distribución Agropecuaria

**AgroControl Pro™** es una plataforma **Cloud-Native + Offline-First** diseñada para distribuidoras de insumos agrícolas (fertilizantes, agroquímicos, semillas y alimentos balanceados) cuyos equipos de ventas operan en valles y fundos con conectividad limitada o nula.

El equipo de campo vende, cobra y registra clientes sin conexión desde su PWA móvil; al recuperar señal, el motor de sincronización idempotente concilia inventario, tesorería y Kárdex de forma atómica en milisegundos sobre **Cloudflare Workers + Neon PostgreSQL Serverless**.

---

## 🏗️ Arquitectura Cloud Empresarial (v1.0.0)

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                 FRONTEND WEB & PWA (Cloudflare Workers Assets)           │
│ React 18 · TypeScript · Vite 6 · Tailwind CSS · Zustand · Workbox · idb  │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │ HTTPS / JSON REST API (CORS + HSTS)
┌────────────────────────────────────▼─────────────────────────────────────┐
│               EDGE API SERVERLESS (Cloudflare Workers)                   │
│   Hono 5 · Drizzle ORM · Zod 4 · Jose JWT · Cloudflare KV (AGRO_KV)      │
│   Observability Logs · Rate Limiting · Revocación Instantánea de Sesión  │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │ Serverless WebSocket / HTTP Pool
┌────────────────────────────────────▼─────────────────────────────────────┐
│            BASE DE DATOS RELACIONAL (Neon PostgreSQL Serverless)         │
│  Triggers Kárdex Inmutable · Bloqueo Pesimista · Branching · PITR Backup │
└──────────────────────────────────────────────────────────────────────────┘
```

### Capacidades Clave
1. **Terminal Móvil Offline-First (PWA):** Persistencia transaccional local en `IndexedDB` (`idb`), precaché `Workbox`, validación de hardware (`X-Device-Id`), validación antifraude de precios en servidor y sincronización **Push/Pull idempotente** sin duplicidad.
2. **Kárdex Inmutable de Grado Financiero:** Triggers nativos en PostgreSQL impiden `UPDATE`/`DELETE` sobre movimientos históricos. Conciliación matemática continua (`CONCILIADO_OK` con `0.000` discrepancias).
3. **Despacho y Liquidación sin Doble Descuento:** Bloqueo pesimista (`FOR UPDATE`) en reservas/despachos, anulación formal auditable, auto-precarga de ventas sincronizadas desde ruta (`ya_vendido_sync`) y retorno limpio de sobrantes al almacén.
4. **Seguridad Zero-Trust & RBAC:** 4 roles (`ADMINISTRADOR_PROPIETARIO`, `ADMINISTRADOR_SECUNDARIO`, `OPERADOR_ALMACEN`, `VENDEDOR`), revocación instantánea de tokens vía `token_version` + **Cloudflare KV**, anti-escalada de privilegios y aislamiento horizontal (anti-IDOR).

---

## 📂 Estructura del Repositorio

```text
AgroControl/
├── worker-api/          # API Edge en Cloudflare Workers (Hono 5 + Drizzle + Zod 4 + Vitest)
├── frontend/            # Portal Web Administrativo + PWA Móvil Offline-First (React 18 + Vite 6)
├── database/
│   ├── migrations/      # Migraciones SQL incrementales (001 a 006)
│   ├── seeds/           # Seed inicial UTF-8 (almacenes, categorías, listas de precios, usuarios)
│   └── init_neon_cloud.sql  # Script consolidado listo para Neon SQL Editor
├── scripts/             # Utilidades de generación de íconos PWA
└── .github/workflows/   # Pipeline CI (PostgreSQL 15 + worker-api Vitest + frontend Vitest/Build)
```

---

## ⚡ Desarrollo Local y Despliegue

### Requisitos
- **Node.js 22 LTS**
- Cuenta en **[Neon](https://neon.tech)** (PostgreSQL Serverless) y **[Cloudflare](https://dash.cloudflare.com)** (Workers + KV)

### 1. Base de Datos (Neon PostgreSQL)
Ejecutar `database/init_neon_cloud.sql` en el **SQL Editor** de tu proyecto Neon (crea tablas, triggers de Kárdex inmutable, índices y datos base).

### 2. Backend Edge (`worker-api`)
```bash
cd worker-api
npm install
# Crear .dev.vars con DATABASE_URL y JWT_SECRET
npm run typecheck
npm test
npm run dev
```

Despliegue en Cloudflare:
```bash
# Staging
npx wrangler deploy --env staging

# Producción
npx wrangler deploy --env production
```

### 3. Frontend Web + PWA (`frontend`)
```bash
cd frontend
npm install
npm run typecheck
npm test
npm run dev
```

Despliegue en Cloudflare:
```bash
# Staging
VITE_API_URL=https://agrocontrol-worker-api-staging.sgit-api.workers.dev/api npm run deploy

# Producción
VITE_API_URL=https://agrocontrol-worker-api-prod.sgit-api.workers.dev/api npx vite build && npx wrangler deploy --env production
```

---

## 🧪 Calidad de Software Verificada (CI/CD)

El pipeline en **GitHub Actions** (`.github/workflows/ci.yml`) ejecuta automáticamente en cada push/PR hacia `main`:
1. Validación completa de migraciones SQL (`001`–`006`) + seed inicial sobre **PostgreSQL 15**.
2. Typecheck estricto (`tsc --noEmit`) en `worker-api` y `frontend`.
3. **108 pruebas unitarias y de integración con Vitest:**
   - `worker-api`: **12 suites / 103 tests** (Auth, Usuarios, Auditoría, Almacenes, Catálogo, Inventario/Kárdex, Clientes, Despacho, Distribución, Liquidaciones, Sincronización, Reportes, Seguridad/Health).
   - `frontend`: **1 suite / 5 tests** (Store móvil Offline-First, cola transaccional, rollback atómico e idempotencia).
4. Compilación de producción Vite 6 + generación de Service Worker PWA (`Workbox`).

---

*© 2026 AgroControl Pro™. Todos los derechos reservados.*
