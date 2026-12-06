import { McpServer } from "@modelcontextprotocol/server";
import { registerGetLogsTool } from "./tools/getLogs.js";
import { registerInspectComposeTool } from "./tools/inspectCompose.js";
import { registerListServicesTool } from "./tools/listServices.js";
import { registerRestartServiceTool } from "./tools/restartService.js";

/**
 * Creates and configures the `mcp-docker-compose` MCP server with all tools registered.
 */
export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "mcp-docker-compose",
      version: "0.1.0",
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  registerListServicesTool(server);
  registerGetLogsTool(server);
  registerInspectComposeTool(server);
  registerRestartServiceTool(server);

  return server;
}
