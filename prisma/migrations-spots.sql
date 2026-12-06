-- Migración aditiva segura (no borra ni modifica columnas existentes en users/drivers)
CREATE TABLE IF NOT EXISTS public.featured_spots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_key TEXT UNIQUE,
  name TEXT NOT NULL,
  municipality TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Destacado',
  description TEXT,
  address TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED')),
  rejection_reason TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rating_avg DOUBLE PRECISION NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.featured_spot_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  spot_key TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_featured_spot_rating_once UNIQUE (spot_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_featured_spots_status ON public.featured_spots(status);
CREATE INDEX IF NOT EXISTS idx_featured_spot_ratings_key ON public.featured_spot_ratings(spot_key);

ALTER TABLE public.users ALTER COLUMN compliments SET DEFAULT '[]'::jsonb;
