import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "../src/server.js";

describe("server", () => {
  it("registers all 4 docker compose tools and responds to tools/list", async () => {
    const server = createServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await server.connect(serverTransport);

    const responses: unknown[] = [];
    clientTransport.onmessage = (msg) => {
      responses.push(msg);
    };
    await clientTransport.start();

    await clientTransport.send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      },
    });

    await clientTransport.send({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });

    await clientTransport.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });

    // Allow microtasks to flush
    await new Promise((resolve) => setTimeout(resolve, 20));

    const listResp = responses.find(
      (r) => typeof r === "object" && r !== null && (r as { id?: number }).id === 2,
    ) as { result?: { tools?: Array<{ name: string }> } } | undefined;

    assert.ok(listResp?.result?.tools, "Expected tools/list response");
    const toolNames = listResp.result.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      "compose_get_logs",
      "compose_inspect_config",
      "compose_list_services",
      "compose_restart_service",
    ]);

    await server.close();
  });
});
