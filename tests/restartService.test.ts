import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DockerComposeError } from "../src/docker/runner.js";
import { restartService } from "../src/tools/restartService.js";

describe("restartService", () => {
  it("runs docker compose restart with default timeout", async () => {
    let capturedArgs: readonly string[] = [];
    let capturedTimeout: number | undefined;

    const result = await restartService(
      { service: "api", cwd: "/app" },
      async (_file, args, opts) => {
        capturedArgs = args;
        capturedTimeout = opts.timeout;
        return { stdout: "", stderr: "Container app-api-1 Restarting\n" };
      },
    );

    assert.deepEqual(capturedArgs, ["compose", "restart", "-t", "10", "api"]);
    assert.equal(capturedTimeout, 25_000);
    assert.equal(result.restarted, true);
    assert.equal(result.service, "api");
    assert.equal(result.timeoutSeconds, 10);
  });

  it("runs docker compose restart with custom timeout and composeFile", async () => {
    let capturedArgs: readonly string[] = [];

    const result = await restartService(
      { service: "worker", timeoutSeconds: 30, composeFile: "compose.dev.yml" },
      async (_file, args) => {
        capturedArgs = args;
        return { stdout: "", stderr: "" };
      },
    );

    assert.deepEqual(capturedArgs, [
      "compose",
      "-f",
      "compose.dev.yml",
      "restart",
      "-t",
      "30",
      "worker",
    ]);
    assert.equal(result.output, "Restarted service 'worker'.");
  });

  it("rejects flag-like service names", async () => {
    await assert.rejects(
      () =>
        restartService(
          { service: "-t" },
          async () => ({ stdout: "", stderr: "" }),
        ),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "INVALID_ARGUMENT",
    );
  });

  it("rejects empty service names", async () => {
    await assert.rejects(() =>
      restartService({ service: "" }, async () => ({ stdout: "", stderr: "" })),
    );
  });
});
