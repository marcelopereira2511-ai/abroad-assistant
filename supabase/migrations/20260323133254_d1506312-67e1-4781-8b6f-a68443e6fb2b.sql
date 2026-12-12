-- profiles: allow user to delete own profile
CREATE POLICY "Users can delete own profile"
ON public.profiles
FOR DELETE
TO authenticated
USING (auth.uid() = id);

-- itineraries: allow user to update own itineraries
CREATE POLICY "Users can update own itineraries"
ON public.itineraries
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id);

-- chat_messages: allow user to update own messages
CREATE POLICY "Users can update own messages"
ON public.chat_messages
FOR UPDATE
TO authenticated
USING (auth.uid() = user_id);

-- chat_messages: allow user to delete own messages
CREATE POLICY "Users can delete own messages"
ON public.chat_messages
FOR DELETE
TO authenticated
USING (auth.uid() = user_id);