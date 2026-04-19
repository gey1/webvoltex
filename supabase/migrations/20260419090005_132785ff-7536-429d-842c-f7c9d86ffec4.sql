ALTER TABLE public.charts ADD COLUMN IF NOT EXISTS jacket_thumb TEXT;
UPDATE public.charts SET jacket_thumb = jacket_url WHERE jacket_thumb IS NULL AND jacket_url IS NOT NULL;