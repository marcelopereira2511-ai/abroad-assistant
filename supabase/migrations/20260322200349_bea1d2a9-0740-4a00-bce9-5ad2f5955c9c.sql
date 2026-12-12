-- SECURITY FIX: Change RLS policies from 'public' role to 'authenticated' role
-- This ensures unauthenticated users cannot access any data

-- chat_messages: fix insert and select policies
DROP POLICY IF EXISTS "Users can create own messages" ON public.chat_messages;
CREATE POLICY "Users can create own messages" ON public.chat_messages
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own messages" ON public.chat_messages;
CREATE POLICY "Users can view own messages" ON public.chat_messages
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- conversations: fix all policies
DROP POLICY IF EXISTS "Users can create own conversations" ON public.conversations;
CREATE POLICY "Users can create own conversations" ON public.conversations
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own conversations" ON public.conversations;
CREATE POLICY "Users can delete own conversations" ON public.conversations
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own conversations" ON public.conversations;
CREATE POLICY "Users can update own conversations" ON public.conversations
  FOR UPDATE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own conversations" ON public.conversations;
CREATE POLICY "Users can view own conversations" ON public.conversations
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- daily_message_usage: fix policies
DROP POLICY IF EXISTS "Users can insert own usage" ON public.daily_message_usage;
CREATE POLICY "Users can insert own usage" ON public.daily_message_usage
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own usage" ON public.daily_message_usage;
CREATE POLICY "Users can update own usage" ON public.daily_message_usage
  FOR UPDATE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own usage" ON public.daily_message_usage;
CREATE POLICY "Users can view own usage" ON public.daily_message_usage
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- itineraries: fix policies
DROP POLICY IF EXISTS "Users can create own itineraries" ON public.itineraries;
CREATE POLICY "Users can create own itineraries" ON public.itineraries
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own itineraries" ON public.itineraries;
CREATE POLICY "Users can delete own itineraries" ON public.itineraries
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can view own itineraries" ON public.itineraries;
CREATE POLICY "Users can view own itineraries" ON public.itineraries
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- itinerary_places: fix policies
DROP POLICY IF EXISTS "Users can create own itinerary places" ON public.itinerary_places;
CREATE POLICY "Users can create own itinerary places" ON public.itinerary_places
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM itineraries WHERE itineraries.id = itinerary_places.itinerary_id AND itineraries.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can view own itinerary places" ON public.itinerary_places;
CREATE POLICY "Users can view own itinerary places" ON public.itinerary_places
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM itineraries WHERE itineraries.id = itinerary_places.itinerary_id AND itineraries.user_id = auth.uid())
  );

-- profiles: fix policies
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id);