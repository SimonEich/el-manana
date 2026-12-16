import { mcpHandlerFor } from "@/lib/mcp/server";
import { userForToken } from "@/lib/server/admin";

/**
 * MCP-Endpunkt für den Claude-Connector: https://<app>/api/mcp/<schlüssel>
 * Der Schlüssel wird in der App unter „KI verbinden“ erzeugt.
 */
async function handle(request: Request, ctx: RouteContext<"/api/mcp/[token]">) {
  const { token } = await ctx.params;
  let userId: string | null;
  try {
    userId = await userForToken(token);
  } catch (e) {
    console.error("MCP: Schlüsselprüfung fehlgeschlagen", e);
    return Response.json({ error: "Server nicht eingerichtet (SUPABASE_SECRET_KEY fehlt?)" }, { status: 500 });
  }
  if (!userId) return Response.json({ error: "Ungültiger oder widerrufener Schlüssel" }, { status: 401 });
  return mcpHandlerFor(userId)(request);
}

export { handle as GET, handle as POST, handle as DELETE };
