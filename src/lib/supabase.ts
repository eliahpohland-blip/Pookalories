import { createClient } from '@supabase/supabase-js';
// Publishable key is intended for client-side use. Never put a secret key here.
export const supabase = createClient(
  'https://yqpkqlomjrxwchewofzt.supabase.co',
  'sb_publishable_UxywUClrA8DSRC9-Dalkfg_5VmyQyj_',
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' } }
);
