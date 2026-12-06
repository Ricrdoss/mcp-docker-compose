#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";

serveStdio(() => createServer(), {
  onerror: (err) => {
    process.stderr.write(`[mcp-docker-compose] ${err.message}\n`);
  },
});
