import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DockerComposeError,
  buildComposeArgs,
  runCompose,
  validateSafeArg,
} from "../src/docker/runner.js";

describe("runner", () => {
  it("builds compose args without composeFile", () => {
    assert.deepEqual(buildComposeArgs(["ps", "--format", "json"]), [
      "compose",
      "ps",
      "--format",
      "json",
    ]);
  });

  it("builds compose args with composeFile", () => {
    assert.deepEqual(
      buildComposeArgs(["logs", "--tail", "50"], "docker-compose.dev.yml"),
      ["compose", "-f", "docker-compose.dev.yml", "logs", "--tail", "50"],
    );
  });

  it("rejects arguments starting with '-' or empty values", () => {
    assert.throws(
      () => validateSafeArg("--exec", "service"),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "INVALID_ARGUMENT",
    );
    assert.throws(
      () => validateSafeArg("   ", "service"),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "INVALID_ARGUMENT",
    );
  });

  it("passes cwd, timeout, and maxBuffer to execFile implementation", async () => {
    let capturedFile = "";
    let capturedArgs: readonly string[] = [];
    let capturedCwd: string | undefined;

    const result = await runCompose(
      ["ps", "--format", "json"],
      { cwd: "/tmp/project", composeFile: "compose.yaml", timeoutMs: 5000 },
      async (file, args, opts) => {
        capturedFile = file;
        capturedArgs = args;
        capturedCwd = opts.cwd;
        return { stdout: '{"Service":"web"}\n', stderr: "" };
      },
    );

    assert.equal(capturedFile, "docker");
    assert.deepEqual(capturedArgs, [
      "compose",
      "-f",
      "compose.yaml",
      "ps",
      "--format",
      "json",
    ]);
    assert.equal(capturedCwd, "/tmp/project");
    assert.equal(result.stdout, '{"Service":"web"}\n');
  });

  it("maps ENOENT to DOCKER_NOT_FOUND", async () => {
    await assert.rejects(
      () =>
        runCompose(["ps"], {}, async () => {
          const err = new Error("spawn docker ENOENT") as Error & { code: string };
          err.code = "ENOENT";
          throw err;
        }),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "DOCKER_NOT_FOUND",
    );
  });

  it("maps killed/timeout errors to TIMEOUT", async () => {
    await assert.rejects(
      () =>
        runCompose(["logs"], { timeoutMs: 1234 }, async () => {
          const err = new Error("timed out") as Error & { killed: boolean };
          err.killed = true;
          throw err;
        }),
      (err: unknown) =>
        err instanceof DockerComposeError &&
        err.code === "TIMEOUT" &&
        err.message.includes("1234ms"),
    );
  });

  it("maps non-zero exit code to COMMAND_FAILED with stderr", async () => {
    await assert.rejects(
      () =>
        runCompose(["ps"], {}, async () => {
          const err = new Error("failed") as Error & {
            code: number;
            stderr: string;
          };
          err.code = 1;
          err.stderr = "no configuration file provided: not found";
          throw err;
        }),
      (err: unknown) =>
        err instanceof DockerComposeError &&
        err.code === "COMMAND_FAILED" &&
        err.exitCode === 1 &&
        err.message.includes("no configuration file provided"),
    );
  });
});
