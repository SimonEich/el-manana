import "server-only";
import { createMcpHandler } from "mcp-handler";
import { INSTRUCTIONS, TOOLS } from "./tools";

/** Erzeugt den MCP-Handler (Claude-Connector) für einen bestimmten Nutzer. */
export function mcpHandlerFor(userId: string) {
  return createMcpHandler(
    (server) => {
      for (const t of TOOLS) {
        server.registerTool(
          t.name,
          { title: t.title, description: t.description, inputSchema: t.inputSchema },
          async (input: unknown) => {
            try {
              const result = await t.run(userId, input as never);
              return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
            } catch (e) {
              return { isError: true, content: [{ type: "text" as const, text: `Fehler: ${(e as Error).message}` }] };
            }
          },
        );
      }
    },
    {
      serverInfo: { name: "El Mañana", version: "1.0.0" },
      instructions: INSTRUCTIONS,
    },
  );
}
