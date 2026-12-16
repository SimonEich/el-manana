import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * Ziel nach Klick auf den Login-Link in der E-Mail.
 *  - ?code=…                 Standard (PKCE): funktioniert nur im selben Browser, in dem der Link angefordert wurde
 *  - ?token_hash=…&type=…    funktioniert auf jedem Gerät (braucht angepasste E-Mail-Vorlage in Supabase)
 * Bei Fehlern geht es mit dem Grund zurück zu /login?fehler=…
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/login?fehler=${encodeURIComponent(reason)}`);

  // Supabase hängt bei abgelaufenen/benutzten Links selbst einen Fehler an.
  const supabaseError = searchParams.get("error_code") ?? searchParams.get("error");
  if (supabaseError) return fail(supabaseError);

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  if (!code && !(tokenHash && type)) return fail("kein_code");

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) =>
        cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
    },
  });

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: type! });

  if (error) return fail(error.code ?? error.message);
  return NextResponse.redirect(`${origin}/`);
}
