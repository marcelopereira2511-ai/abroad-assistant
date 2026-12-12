-- SECURITY FIX: Fix profiles INSERT policy to authenticated only
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

-- SECURITY FIX: Remove client-side write access to usage tables
-- Usage should only be incremented server-side to prevent manipulation
-- feature_usage: remove authenticated INSERT/UPDATE policies
DROP POLICY IF EXISTS "Users can insert own usage" ON public.feature_usage;
DROP POLICY IF EXISTS "Users can update own usage" ON public.feature_usage;

-- Re-create as service_role only write policies
CREATE POLICY "Service role can insert usage" ON public.feature_usage
  FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY "Service role can update usage" ON public.feature_usage
  FOR UPDATE TO service_role USING (true);

-- daily_message_usage: remove authenticated INSERT/UPDATE policies
DROP POLICY IF EXISTS "Users can insert own usage" ON public.daily_message_usage;
DROP POLICY IF EXISTS "Users can update own usage" ON public.daily_message_usage;

-- Re-create as service_role only write policies
CREATE POLICY "Service role can insert daily usage" ON public.daily_message_usage
  FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY "Service role can update daily usage" ON public.daily_message_usage
  FOR UPDATE TO service_role USING (true);