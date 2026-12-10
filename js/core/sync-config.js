// Cloud sync connection (Supabase). Filling these in means every device that opens the app only needs to sign in.
// The key here is the PUBLIC "publishable"/"anon" key – it is safe to ship, because row-level security in the
// database only lets each signed-in user see their own rows. Never put the secret/service_role key here.
// Settings → Sync can override these per device.
CC.SYNC_CONFIG = {
  url: 'https://rnutvphdnkdsauleqrln.supabase.co',
  key: 'sb_publishable_eVBOrG5OkqDxAucji6ez7g_HrOl6UcE',
};
