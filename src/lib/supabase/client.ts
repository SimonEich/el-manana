import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseKey, supabaseUrl } from "./env";

let client: SupabaseClient | undefined;

/** Supabase-Client für den Browser (eine Instanz pro Tab). */
export function getSupabase(): SupabaseClient {
  if (!client) client = createBrowserClient(supabaseUrl, supabaseKey);
  return client;
}
