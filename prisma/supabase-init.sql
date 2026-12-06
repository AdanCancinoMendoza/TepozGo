-- ============================================================================
-- TepozGo - Supabase Initialization SQL (PostGIS + pgcrypto + Indexes + Triggers + Storage)
-- ============================================================================

-- 1. Extensiones base
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Índices espaciales GiST y parciales de alto rendimiento
CREATE INDEX IF NOT EXISTS idx_drivers_geom ON public.drivers USING GIST (current_geom);
CREATE INDEX IF NOT EXISTS idx_drivers_status_available ON public.drivers (status) WHERE status = 'AVAILABLE';
CREATE INDEX IF NOT EXISTS idx_saved_places_geom ON public.saved_places USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_rides_pickup_geom ON public.rides USING GIST (pickup_geom);
CREATE INDEX IF NOT EXISTS idx_rides_dest_geom ON public.rides USING GIST (dest_geom);
CREATE INDEX IF NOT EXISTS idx_rides_passenger_created ON public.rides (passenger_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rides_active_status ON public.rides (status)
  WHERE status IN ('SEARCHING', 'APPROACHING_PICKUP', 'ARRIVED_AT_PICKUP', 'IN_TRIP');
CREATE INDEX IF NOT EXISTS idx_offers_ride_status ON public.ride_offers (ride_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_ride_created ON public.ride_messages (ride_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_safety_events_geom ON public.safety_events USING GIST (geom);

-- 3. Restricciones CHECK
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_ride_ratings_stars_range'
  ) THEN
    ALTER TABLE public.ride_ratings
      ADD CONSTRAINT chk_ride_ratings_stars_range CHECK (stars BETWEEN 1 AND 5);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_featured_spots_status'
  ) THEN
    ALTER TABLE public.featured_spots
      ADD CONSTRAINT chk_featured_spots_status
      CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_featured_spot_ratings_stars'
  ) THEN
    ALTER TABLE public.featured_spot_ratings
      ADD CONSTRAINT chk_featured_spot_ratings_stars CHECK (stars >= 1 AND stars <= 5);
  END IF;
END $$;

-- 4. Triggers automáticos para sincronizar lat/lng <-> PostGIS GEOGRAPHY(Point, 4326)
CREATE OR REPLACE FUNCTION public.sync_drivers_geom()
RETURNS trigger AS $$
BEGIN
  IF NEW.current_lat IS NOT NULL AND NEW.current_lng IS NOT NULL THEN
    NEW.current_geom := ST_SetSRID(ST_MakePoint(NEW.current_lng, NEW.current_lat), 4326)::geography;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_drivers_geom ON public.drivers;
CREATE TRIGGER trg_drivers_geom
BEFORE INSERT OR UPDATE OF current_lat, current_lng ON public.drivers
FOR EACH ROW EXECUTE FUNCTION public.sync_drivers_geom();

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

CREATE OR REPLACE FUNCTION public.sync_safety_events_geom()
RETURNS trigger AS $$
BEGIN
  IF NEW.lat IS NOT NULL AND NEW.lng IS NOT NULL THEN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326)::geography;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_safety_events_geom ON public.safety_events;
CREATE TRIGGER trg_safety_events_geom
BEFORE INSERT OR UPDATE OF lat, lng ON public.safety_events
FOR EACH ROW EXECUTE FUNCTION public.sync_safety_events_geom();

-- 5. Supabase Storage Buckets
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('driver-avatars', 'driver-avatars', true),
  ('taxi-photos', 'taxi-photos', true),
  ('driver-documents', 'driver-documents', false)
ON CONFLICT (id) DO NOTHING;
