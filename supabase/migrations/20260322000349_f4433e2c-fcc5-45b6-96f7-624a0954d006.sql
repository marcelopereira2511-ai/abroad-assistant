-- Itineraries table
CREATE TABLE public.itineraries (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('relocate', 'visit')),
  city TEXT NOT NULL,
  move_date DATE,
  num_days INTEGER,
  interests TEXT,
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.itineraries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own itineraries"
  ON public.itineraries FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create own itineraries"
  ON public.itineraries FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete own itineraries"
  ON public.itineraries FOR DELETE USING (auth.uid() = user_id);

-- Itinerary places (markers on the map)
CREATE TABLE public.itinerary_places (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  itinerary_id UUID NOT NULL REFERENCES public.itineraries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  day_number INTEGER,
  place_type TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.itinerary_places ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own itinerary places"
  ON public.itinerary_places FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.itineraries WHERE id = itinerary_id AND user_id = auth.uid()
  ));
CREATE POLICY "Users can create own itinerary places"
  ON public.itinerary_places FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.itineraries WHERE id = itinerary_id AND user_id = auth.uid()
  ));

CREATE INDEX idx_itinerary_places_itinerary ON public.itinerary_places(itinerary_id);
CREATE INDEX idx_itineraries_user ON public.itineraries(user_id);