CREATE TABLE public.daily_snapshots (
  kind text NOT NULL,
  league text NOT NULL,
  day text NOT NULL,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, league, day)
);
GRANT SELECT ON public.daily_snapshots TO anon, authenticated;
ALTER TABLE public.daily_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read snapshots" ON public.daily_snapshots FOR SELECT TO anon, authenticated USING (true);