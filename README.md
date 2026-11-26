# TepozGo Backend (NestJS Monorepo + Prisma/Supabase + Redis + Socket.IO)

Backend de microservicios para **TepozGo** (sistema de taxis concesionados tipo Uber con cotizaciones en tiempo real, PIN de abordaje, GPS en vivo y seguridad).

## 1. Arquitectura del Monorepo

```text
apps/
├── api-gateway/             # HTTP REST (/api/v1/*) + Socket.IO (/realtime) + Swagger (/docs) + /health
├── auth-users-service/      # Google Sign-In, Phone OTP, Registro +18, JWT, lugares guardados, strikes
├── drivers-fleet-service/   # Registro/verificación de taxistas, estado de turno y Supabase Storage
├── geo-location-service/    # GPS en vivo (Redis GEO), taxis cercanos, FareCalculator y caché de lugares
├── rides-bidding-service/   # Ciclo del viaje, ofertas, aceptación atómica SQL, PIN, cancelaciones, rating
├── chat-safety-service/     # Chat por viaje, share-link temporal, botón SOS y reportes
├── notifications-service/   # Push notifications vía Firebase Admin SDK (FCM) + SMS/WhatsApp OTP
└── core-services/           # Runner agrupado (los 6 microservicios) para despliegue económico en Render

libs/
├── common/                  # DTOs (class-validator), constantes de patrones/eventos, FareCalculator, Pino
├── database/                # PrismaService (Supabase PostgreSQL + PostGIS) y SupabaseStorageService
└── redis/                   # Cliente ioredis, configuración Upstash/local, Redis GEO y Pub/Sub

prisma/
├── schema.prisma            # 9 modelos (users, refresh_tokens, saved_places, drivers, rides, ride_offers, ride_messages, ride_ratings, safety_alerts)
└── supabase-init.sql        # Extensión PostGIS, índices GiST, triggers lat/lng->geom y buckets de Storage
```

## 2. Configuración inicial

### Paso 1: Variables de entorno
Copia `.env.example` a `.env` y llena las credenciales de Supabase, Redis (local o Upstash), JWT y Firebase:

```bash
cp .env.example .env
```

### Paso 2: Base de datos Supabase (PostgreSQL + PostGIS)
1. En el **SQL Editor** de Supabase habilita PostGIS antes o después del primer push:
   ```sql
   CREATE EXTENSION IF NOT EXISTS postgis;
   ```
2. Empuja el esquema con Prisma:
   ```bash
   npm run prisma:generate
   npm run prisma:push
   ```
3. Ejecuta [`prisma/supabase-init.sql`](prisma/supabase-init.sql) en Supabase SQL Editor para crear:
   - Índices espaciales GiST (`saved_places`, `rides`, `safety_alerts`).
   - Triggers automáticos que sincronizan `lat`/`lng` con columnas `GEOGRAPHY(Point, 4326)`.
   - Buckets de Supabase Storage: `driver-avatars`, `taxi-photos` y `driver-documents` (privado).

## 3. Ejecución local

### Opción A: Solo Redis en Docker + NestJS en modo watch (recomendado para desarrollo)
```bash
docker compose up -d redis

# Modo compacto (api-gateway + core-services):
npm run start:dev

# O los 7 servicios separados en paralelo:
npm run start:dev:all
```

### Opción B: Todo en Docker Compose
```bash
# 2 contenedores (gateway + core-services) + Redis:
docker compose --profile compact up --build

# 7 microservicios aislados + Redis:
docker compose --profile full up --build
```

Swagger (solo en desarrollo): `http://localhost:3000/docs`  
Health Check: `http://localhost:3000/health`

## 4. Contrato WebSocket (Socket.IO)

- **Namespace**: `/realtime`
- **Autenticación**: enviar JWT Access Token en `auth: { token: "<jwt>" }` o header `Authorization: Bearer <jwt>`.
- **Eventos Cliente -> Servidor**:
  - `ride:join` `{ rideId }` *(verifica que el usuario sea el pasajero o el chofer del viaje)*
  - `ride:leave` `{ rideId }`
  - `driver:location_update` `{ lat, lng, bearing, speed, rideId? }`
  - `geo:watch_nearby` `{ lat, lng, radiusKm? }`
  - `chat:send` `{ rideId, body }`
  - `chat:typing` `{ rideId, isTyping }`
- **Eventos Servidor -> Cliente**:
  - `ride:new_request` *(a choferes disponibles)*
  - `ride:offer_received` *(al pasajero)*
  - `ride:driver_location` *(al room del viaje)*
  - `ride:status_changed` *(al room del viaje, pasajero y chofer)*
  - `geo:nearby_drivers` / `geo:driver_unavailable`
  - `chat:message` / `chat:typing`

## 5. Despliegue económico en Render

El archivo [`render.yaml`](render.yaml) despliega inicialmente en **2 contenedores**:
1. `tepozgo-api-gateway` (Web Service público con HTTPS automático).
2. `tepozgo-core-services` (Background Worker que ejecuta los 6 microservicios internos conectados a Upstash Redis).

Cuando el tráfico crezca, puedes separar `geo-location-service` y `rides-bidding-service` en sus propios workers en Render cambiando solo el `APP_NAME` del build arg, sin modificar el código.
