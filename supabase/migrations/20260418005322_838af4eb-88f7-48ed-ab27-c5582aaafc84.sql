ALTER TABLE public.scores ADD COLUMN IF NOT EXISTS last_played_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_scores_chart_user_lastplayed ON public.scores(user_id, chart_id, last_played_at DESC);
CREATE INDEX IF NOT EXISTS idx_charts_created ON public.charts(created_at DESC);