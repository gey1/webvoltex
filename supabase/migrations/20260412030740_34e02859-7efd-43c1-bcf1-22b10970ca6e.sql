
-- Charts table for cloud storage
CREATE TABLE public.charts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'NOV',
  level INTEGER NOT NULL DEFAULT 1,
  bpm TEXT NOT NULL DEFAULT '',
  ksh_content TEXT NOT NULL,
  audio_data BYTEA,
  jacket_url TEXT,
  source_url TEXT,
  note_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.charts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can view charts"
  ON public.charts FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can insert their own charts"
  ON public.charts FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own charts"
  ON public.charts FOR UPDATE TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own charts"
  ON public.charts FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Scores table
CREATE TABLE public.scores (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  chart_id UUID NOT NULL REFERENCES public.charts(id) ON DELETE CASCADE,
  score INTEGER NOT NULL DEFAULT 0,
  grade TEXT NOT NULL DEFAULT 'D',
  ex_score INTEGER NOT NULL DEFAULT 0,
  max_combo INTEGER NOT NULL DEFAULT 0,
  gauge REAL NOT NULL DEFAULT 0,
  gauge_type TEXT NOT NULL DEFAULT 'EFFECTIVE',
  cleared BOOLEAN NOT NULL DEFAULT false,
  judgments JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own scores"
  ON public.scores FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own scores"
  ON public.scores FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own scores"
  ON public.scores FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Indexes
CREATE INDEX idx_charts_user_id ON public.charts(user_id);
CREATE INDEX idx_charts_title ON public.charts(title);
CREATE INDEX idx_charts_artist ON public.charts(artist);
CREATE INDEX idx_charts_level ON public.charts(level);
CREATE INDEX idx_scores_chart_id ON public.scores(chart_id);
CREATE INDEX idx_scores_user_id ON public.scores(user_id);
CREATE INDEX idx_scores_score ON public.scores(score DESC);

-- Updated_at trigger
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_charts_updated_at
  BEFORE UPDATE ON public.charts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
