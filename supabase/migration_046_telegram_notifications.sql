-- ============================================================================
-- Migration 046: Telegram Admin Notifications Configuration
-- DigiVerse - Safe, Idempotent (set real credentials via Admin > Settings or Vercel env)
-- ============================================================================

insert into public.app_meta (key, value, updated_at)
values
  ('telegram_notifications_enabled', 'true', now())
on conflict (key) do nothing;

notify pgrst, 'reload schema';

