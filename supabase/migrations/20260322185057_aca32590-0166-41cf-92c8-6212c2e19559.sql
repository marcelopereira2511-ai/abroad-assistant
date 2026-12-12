CREATE POLICY "Service role can delete profiles"
ON public.profiles FOR DELETE
TO service_role
USING (true);

CREATE POLICY "Service role can delete usage"
ON public.daily_message_usage FOR DELETE
TO service_role
USING (true);

CREATE POLICY "Service role can delete messages"
ON public.chat_messages FOR DELETE
TO service_role
USING (true);

CREATE POLICY "Service role can delete itinerary places"
ON public.itinerary_places FOR DELETE
TO service_role
USING (true);