import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DockerComposeError } from "../src/docker/runner.js";
import { getLogs, processLogs } from "../src/tools/getLogs.js";

describe("getLogs", () => {
  it("builds expected args with defaults and optional service", async () => {
    let capturedArgs: readonly string[] = [];

    const result = await getLogs(
      { service: "api", tail: 50, composeFile: "compose.yml" },
      async (_file, args) => {
        capturedArgs = args;
        return {
          stdout: "api-1 | Server started\napi-1 | DB_PASSWORD=secret123\n",
          stderr: "",
        };
      },
    );

    assert.deepEqual(capturedArgs, [
      "compose",
      "-f",
      "compose.yml",
      "logs",
      "--no-color",
      "--tail",
      "50",
      "api",
    ]);
    assert.ok(!result.logs.includes("secret123"));
    assert.ok(result.logs.includes("DB_PASSWORD=[REDACTED]"));
    assert.equal(result.truncated, false);
  });

  it("filters error lines when errorsOnly is true", () => {
    const raw = [
      "INFO Booting server",
      "ERROR Connection refused to postgres://user:pw@db:5432",
      "DEBUG Health check ok",
      "FATAL Unhandled exception in worker",
      "WARN Retrying...",
      "TypeError: Cannot read properties of undefined",
    ].join("\n");

    const result = processLogs(raw, true);
    assert.equal(result.lineCount, 3);
    assert.ok(result.logs.includes("ERROR Connection refused"));
    assert.ok(result.logs.includes("postgres://user:[REDACTED]@db:5432"));
    assert.ok(result.logs.includes("FATAL Unhandled exception"));
    assert.ok(result.logs.includes("TypeError:"));
    assert.ok(!result.logs.includes("INFO Booting server"));
  });

  it("truncates logs exceeding 20,000 characters", () => {
    const longOutput = "x".repeat(25_000);
    const result = processLogs(longOutput, false);
    assert.equal(result.truncated, true);
    assert.ok(result.logs.length <= 20_000);
    assert.ok(result.logs.startsWith("...[truncated earlier logs"));
  });

  it("rejects flag-like service names", async () => {
    await assert.rejects(
      () => getLogs({ service: "--follow" }, async () => ({ stdout: "", stderr: "" })),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "INVALID_ARGUMENT",
    );
  });
});
