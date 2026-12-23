// Optional Supabase backend — only active when the two EXPO_PUBLIC_
// values are set in `.env` (see .env.example). With no values, this
// module returns null and the app runs in local/demo mode.
//
// SECURITY NOTE (read this before going live): this demo-grade setup
// uses the anon key and permissive policies in supabase/schema.sql,
// because Supabase Auth is email-based and Chat Spark accounts are
// username + password. Messages are end-to-end encrypted on-device, so
// Supabase only ever sees ciphertext — but WHO messaged WHOM and WHEN
// is visible in the tables, and a leaked anon key lets anyone read
// that metadata. For a production app, switch to Supabase Auth
// (email login) and restrictive row-level security. Never paste the
// service_role key into the app.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
