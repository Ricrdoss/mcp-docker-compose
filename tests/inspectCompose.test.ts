import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DockerComposeError } from "../src/docker/runner.js";
import {
  inspectComposeConfig,
  parseComposeConfig,
} from "../src/tools/inspectCompose.js";

const SAMPLE_CONFIG = JSON.stringify({
  services: {
    api: {
      image: "myorg/api:latest",
      environment: {
        PORT: "3000",
        JWT_SECRET: "super-secret-jwt",
        DATABASE_URL: "postgres://user:pass123@db:5432/app",
      },
      ports: [{ mode: "ingress", target: 3000, published: "3000", protocol: "tcp" }],
      depends_on: {
        db: { condition: "service_healthy" },
      },
    },
    db: {
      image: "postgres:16-alpine",
      environment: {
        POSTGRES_PASSWORD: "db-password",
        POSTGRES_USER: "app",
      },
      ports: ["5432:5432"],
    },
  },
});

describe("inspectCompose", () => {
  it("extracts image, redacted env, ports, and depends_on for all services", () => {
    const parsed = parseComposeConfig(SAMPLE_CONFIG);

    assert.equal(parsed.api.image, "myorg/api:latest");
    assert.deepEqual(parsed.api.environment, {
      PORT: "3000",
      JWT_SECRET: "[REDACTED]",
      DATABASE_URL: "[REDACTED]",
    });
    assert.deepEqual(parsed.api.ports, ["3000:3000/tcp"]);
    assert.deepEqual(parsed.api.depends_on, { db: "service_healthy" });

    assert.equal(parsed.db.environment.POSTGRES_PASSWORD, "[REDACTED]");
    assert.equal(parsed.db.environment.POSTGRES_USER, "app");
    assert.deepEqual(parsed.db.ports, ["5432:5432"]);
  });

  it("filters to a single requested service", async () => {
    let capturedArgs: readonly string[] = [];

    const result = await inspectComposeConfig(
      { service: "api", composeFile: "compose.yml" },
      async (_file, args) => {
        capturedArgs = args;
        return { stdout: SAMPLE_CONFIG, stderr: "" };
      },
    );

    assert.deepEqual(capturedArgs, [
      "compose",
      "-f",
      "compose.yml",
      "config",
      "--format",
      "json",
    ]);
    assert.deepEqual(Object.keys(result.services), ["api"]);
  });

  it("throws INVALID_ARGUMENT when requested service does not exist", () => {
    assert.throws(
      () => parseComposeConfig(SAMPLE_CONFIG, "nonexistent"),
      (err: unknown) =>
        err instanceof DockerComposeError && err.code === "INVALID_ARGUMENT",
    );
  });
});
