import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { z } from "zod";
import { todayIn } from "@/lib/mcp/data";
import { INSTRUCTIONS, TOOLS } from "@/lib/mcp/tools";
import { supabaseKey, supabaseUrl } from "@/lib/supabase/env";

/**
 * KI-Chat in der App. Antwortet als Zeilen-JSON (NDJSON):
 *   {"type":"text","text":"…"}      Textstück der Antwort
 *   {"type":"tool","name":"…","title":"…","writes":true}   Werkzeug wird benutzt
 *   {"type":"done","changed":true}  fertig (changed = Daten wurden geändert)
 *   {"type":"error","message":"…"}
 */

export const maxDuration = 300;

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
const MAX_HISTORY = 40;

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20000) }))
    .min(1),
});

const CHAT_STYLE = `Du chattest direkt in der App El Mañana mit dem Nutzer (Schweiz, Deutsch). Antworte kurz und freundlich, ohne Markdown-Tabellen; einfache Listen sind ok.
Daten schreibst du als „Mo 21.12.“. Nenne keine IDs.
Wenn eine Bitte mehrdeutig ist und Daten ändern würde, frag kurz nach, statt zu raten.
Für einen Wochenrückblick: hol die Woche und die Notizen der Woche, fasse zusammen was erledigt ist, was offen blieb, und schlage 1–3 Dinge für nächste Woche vor.`;

async function currentUserId(): Promise<string | null> {
  const store = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data } = await supabase.auth.getClaims();
  return (data?.claims?.sub as string | undefined) ?? null;
}

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "ANTHROPIC_API_KEY ist auf dem Server nicht eingerichtet." }, { status: 503 });
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Ungültige Anfrage" }, { status: 400 });

  // Verlauf kürzen und so zuschneiden, dass er mit einer Nutzer-Nachricht beginnt.
  let history = parsed.data.messages.slice(-MAX_HISTORY);
  while (history.length && history[0].role !== "user") history = history.slice(1);
  if (!history.length || history[history.length - 1].role !== "user") {
    return Response.json({ error: "Die letzte Nachricht muss vom Nutzer sein" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      let changed = false;

      const tools = TOOLS.map((t) =>
        betaZodTool({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          eager_input_streaming: true,
          run: async (input) => {
            send({ type: "tool", name: t.name, title: t.title, writes: t.writes });
            try {
              const result = await t.run(userId, input as never);
              if (t.writes) changed = true;
              return JSON.stringify(result);
            } catch (e) {
              return `Fehler: ${(e as Error).message}`;
            }
          },
        }),
      );

      const client = new Anthropic();
      const today = todayIn();
      const params = {
        model: MODEL,
        max_tokens: 16000,
        thinking: { type: "adaptive" as const },
        output_config: { effort: "medium" as const },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default" as const,
        system: [
          { type: "text" as const, text: `${INSTRUCTIONS}\n\n${CHAT_STYLE}`, cache_control: { type: "ephemeral" as const } },
          { type: "text" as const, text: `Heute ist ${today} (Zeitzone ${process.env.APP_TIMEZONE || "Europe/Zurich"}).` },
        ],
        tools,
        messages: history,
        stream: true as const,
      };

      try {
        let runner = client.beta.messages.toolRunner(params);
        for (let attempt = 0; ; attempt++) {
          try {
            for await (const messageStream of runner) {
              for await (const event of messageStream) {
                if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
                  send({ type: "text", text: event.delta.text });
                }
              }
              const message = await messageStream.finalMessage();
              attempt = 0;
              if (message.stop_reason === "refusal") {
                send({ type: "text", text: "\n\n(Dazu kann ich leider nichts sagen.)" });
                break;
              }
              if (message.stop_reason === "max_tokens" && message.content.some((b) => b.type === "tool_use")) {
                send({ type: "text", text: "\n\n(Die Antwort wurde zu lang und abgebrochen.)" });
                break;
              }
              // Absatz zwischen Text vor und nach Werkzeug-Aufrufen
              if (message.stop_reason === "tool_use") send({ type: "text", text: "\n\n" });
            }
            break;
          } catch (err) {
            if (err instanceof Anthropic.APIError || attempt >= 2) throw err;
            runner = client.beta.messages.toolRunner({ ...runner.params });
          }
        }
        send({ type: "done", changed });
      } catch (err) {
        console.error("Chat-Fehler", err);
        let message = "Die KI ist gerade nicht erreichbar. Versuch es gleich nochmal.";
        if (err instanceof Anthropic.AuthenticationError) message = "Der API-Schlüssel für die KI ist ungültig.";
        else if (err instanceof Anthropic.RateLimitError) message = "Zu viele Anfragen – bitte kurz warten.";
        else if (err instanceof Anthropic.BadRequestError) message = `Anfrage abgelehnt: ${err.message}`;
        send({ type: "error", message });
        send({ type: "done", changed });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
