import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { loadEvents, type CalendarSource } from "@/lib/server/calendar";
import { supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * GET /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Termine der abonnierten Kalender des angemeldeten Nutzers.
 * Die Kalender-Links werden serverseitig aus den Einstellungen gelesen (kein offener Proxy).
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const from = request.nextUrl.searchParams.get("from") ?? "";
  const to = request.nextUrl.searchParams.get("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to) || to < from) {
    return NextResponse.json({ error: "from/to fehlen" }, { status: 400 });
  }
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (span > 62) return NextResponse.json({ error: "Zeitraum zu gross" }, { status: 400 });

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: () => {},
    },
  });
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });

  const { data, error } = await supabase
    .from("user_settings")
    .select("value, updated_at")
    .eq("user_id", userId)
    .eq("key", "calendars")
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const sources = ((data?.[0]?.value as { sources?: CalendarSource[] } | undefined)?.sources ?? []).slice(0, 5);
  if (sources.length === 0) return NextResponse.json({ events: [], errors: [] });

  const result = await loadEvents(sources, from, to);
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
