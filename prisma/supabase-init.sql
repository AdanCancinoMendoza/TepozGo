-- ============================================================================
-- TepozGo - Supabase Initialization SQL (PostGIS + Triggers + Storage Buckets)
-- Ejecutar en Supabase SQL Editor DESPUÉS de `npm run prisma:push` o migración
-- ============================================================================

-- 1. Habilitar extensión PostGIS
CREATE EXTENSION IF NOT EXISTS postgis;

-- 2. Índices espaciales GiST para consultas rápidas por radio
CREATE INDEX IF NOT EXISTS idx_saved_places_geom ON public.saved_places USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_rides_pickup_geom ON public.rides USING GIST (pickup_geom);
CREATE INDEX IF NOT EXISTS idx_rides_dest_geom ON public.rides USING GIST (dest_geom);
CREATE INDEX IF NOT EXISTS idx_safety_alerts_geom ON public.safety_alerts USING GIST (geom);

-- 3. Triggers automáticos para sincronizar lat/lng <-> PostGIS GEOGRAPHY(Point, 4326)
CREATE OR REPLACE FUNCTION public.sync_saved_places_geom()
RETURNS trigger AS $$
BEGIN
  IF NEW.lat IS NOT NULL AND NEW.lng IS NOT NULL THEN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_saved_places_geom ON public.saved_places;
CREATE TRIGGER trg_saved_places_geom
BEFORE INSERT OR UPDATE OF lat, lng ON public.saved_places
FOR EACH ROW EXECUTE FUNCTION public.sync_saved_places_geom();

CREATE OR REPLACE FUNCTION public.sync_rides_geom()
RETURNS trigger AS $$
BEGIN
  IF NEW.pickup_lat IS NOT NULL AND NEW.pickup_lng IS NOT NULL THEN
    NEW.pickup_geom := ST_SetSRID(ST_MakePoint(NEW.pickup_lng, NEW.pickup_lat), 4326)::geography;
  END IF;
  IF NEW.dest_lat IS NOT NULL AND NEW.dest_lng IS NOT NULL THEN
    NEW.dest_geom := ST_SetSRID(ST_MakePoint(NEW.dest_lng, NEW.dest_lat), 4326)::geography;
  ELSE
    NEW.dest_geom := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rides_geom ON public.rides;
CREATE TRIGGER trg_rides_geom
BEFORE INSERT OR UPDATE OF pickup_lat, pickup_lng, dest_lat, dest_lng ON public.rides
FOR EACH ROW EXECUTE FUNCTION public.sync_rides_geom();

CREATE OR REPLACE FUNCTION public.sync_safety_alerts_geom()
RETURNS trigger AS $$
BEGIN
  IF NEW.lat IS NOT NULL AND NEW.lng IS NOT NULL THEN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_safety_alerts_geom ON public.safety_alerts;
CREATE TRIGGER trg_safety_alerts_geom
BEFORE INSERT OR UPDATE OF lat, lng ON public.safety_alerts
FOR EACH ROW EXECUTE FUNCTION public.sync_safety_alerts_geom();

-- 4. Supabase Storage Buckets (driver-avatars, taxi-photos, driver-documents)
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('driver-avatars', 'driver-avatars', true),
  ('taxi-photos', 'taxi-photos', true),
  ('driver-documents', 'driver-documents', false)
ON CONFLICT (id) DO NOTHING;
