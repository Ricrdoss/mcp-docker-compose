import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  listServices,
  parseComposePsOutput,
} from "../src/tools/listServices.js";

describe("listServices", () => {
  it("parses NDJSON output from docker compose ps --format json", () => {
    const ndjson = [
      JSON.stringify({
        Service: "api",
        Name: "app-api-1",
        State: "running",
        Status: "Up 2 hours (healthy)",
        Health: "healthy",
        Publishers: [
          { URL: "0.0.0.0", TargetPort: 3000, PublishedPort: 3000, Protocol: "tcp" },
        ],
      }),
      JSON.stringify({
        Service: "db",
        Name: "app-db-1",
        State: "running",
        Status: "Up 2 hours",
        Health: "",
        Publishers: [{ TargetPort: 5432, PublishedPort: 0, Protocol: "tcp" }],
      }),
    ].join("\n");

    const services = parseComposePsOutput(ndjson);
    assert.deepEqual(services, [
      {
        service: "api",
        containerName: "app-api-1",
        state: "running",
        status: "Up 2 hours (healthy)",
        health: "healthy",
        ports: ["0.0.0.0:3000->3000/tcp"],
      },
      {
        service: "db",
        containerName: "app-db-1",
        state: "running",
        status: "Up 2 hours",
        health: "",
        ports: ["5432/tcp"],
      },
    ]);
  });

  it("handles empty output and JSON array output", () => {
    assert.deepEqual(parseComposePsOutput(""), []);
    assert.deepEqual(parseComposePsOutput("   \n  "), []);

    const arr = JSON.stringify([
      { Service: "redis", Name: "app-redis-1", State: "exited", Publishers: [] },
    ]);
    const parsed = parseComposePsOutput(arr);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].service, "redis");
    assert.equal(parsed[0].state, "exited");
  });

  it("invokes docker compose ps --format json with options", async () => {
    let capturedArgs: readonly string[] = [];

    const result = await listServices(
      { cwd: "/workspace", composeFile: "compose.prod.yml" },
      async (_file, args) => {
        capturedArgs = args;
        return {
          stdout: '{"Service":"web","Name":"web-1","State":"running"}\n',
          stderr: "",
        };
      },
    );

    assert.deepEqual(capturedArgs, [
      "compose",
      "-f",
      "compose.prod.yml",
      "ps",
      "--format",
      "json",
    ]);
    assert.equal(result.services.length, 1);
    assert.equal(result.services[0].service, "web");
  });
});
