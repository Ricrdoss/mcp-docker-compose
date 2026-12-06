import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isSensitiveKey,
  redactEnvMap,
  redactLogText,
  redactUriCredentials,
} from "../src/docker/redactor.js";

describe("redactor", () => {
  it("detects sensitive environment variable keys case-insensitively", () => {
    const sensitive = [
      "DB_PASSWORD",
      "jwt_secret",
      "GITHUB_TOKEN",
      "OPENAI_API_KEY",
      "SSH_PRIVATE_KEY",
      "AWS_ACCESS_KEY_ID",
      "BASIC_AUTH",
      "SENTRY_DSN",
      "DATABASE_URL",
    ];

    for (const key of sensitive) {
      assert.equal(isSensitiveKey(key), true, `Expected ${key} to be sensitive`);
    }

    assert.equal(isSensitiveKey("NODE_ENV"), false);
    assert.equal(isSensitiveKey("PORT"), false);
    assert.equal(isSensitiveKey("LOG_LEVEL"), false);
  });

  it("redacts URI credentials while preserving scheme, user, and host", () => {
    assert.equal(
      redactUriCredentials("postgres://appuser:s3cr3t@db:5432/mydb"),
      "postgres://appuser:[REDACTED]@db:5432/mydb",
    );
    assert.equal(
      redactUriCredentials("redis://default:pass123@redis:6379/0"),
      "redis://default:[REDACTED]@redis:6379/0",
    );
    assert.equal(
      redactUriCredentials("https://example.com/health"),
      "https://example.com/health",
    );
  });

  it("redacts sensitive keys and URI credentials in env maps", () => {
    const redacted = redactEnvMap({
      NODE_ENV: "production",
      POSTGRES_PASSWORD: "super-secret-password",
      REDIS_URL: "redis://default:redispass@cache:6379",
      OPTIONAL_VAR: null,
      UNDEFINED_VAR: undefined,
    });

    assert.deepEqual(redacted, {
      NODE_ENV: "production",
      POSTGRES_PASSWORD: "[REDACTED]",
      REDIS_URL: "redis://default:[REDACTED]@cache:6379",
      OPTIONAL_VAR: null,
      UNDEFINED_VAR: null,
    });
  });

  it("redacts inline secrets, bearer tokens, and URIs in raw log text", () => {
    const raw = [
      '2026-01-01 INFO Connecting to postgres://admin:hunter2@postgres:5432/app',
      '2026-01-01 DEBUG API_KEY="sk-live-123456" TOKEN=tok_abc123',
      "2026-01-01 WARN Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
      "2026-01-01 INFO Server listening on port 3000",
    ].join("\n");

    const redacted = redactLogText(raw);

    assert.ok(!redacted.includes("hunter2"));
    assert.ok(!redacted.includes("sk-live-123456"));
    assert.ok(!redacted.includes("tok_abc123"));
    assert.ok(!redacted.includes("eyJhbGciOiJIUzI1NiJ9"));
    assert.ok(redacted.includes("postgres://admin:[REDACTED]@postgres:5432/app"));
    assert.ok(redacted.includes('API_KEY="[REDACTED]"'));
    assert.ok(redacted.includes("TOKEN=[REDACTED]"));
    assert.ok(redacted.includes("Bearer [REDACTED]"));
    assert.ok(redacted.includes("Server listening on port 3000"));
  });
});
