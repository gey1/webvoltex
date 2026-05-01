ALTER TABLE public.charts ADD COLUMN IF NOT EXISTS chart_source text NOT NULL DEFAULT 'local';

CREATE INDEX IF NOT EXISTS idx_charts_source ON public.charts (chart_source);
CREATE INDEX IF NOT EXISTS idx_charts_user_title_artist ON public.charts (user_id, title, artist);