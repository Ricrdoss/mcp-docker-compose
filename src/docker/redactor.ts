const REDACTED = "[REDACTED]";

const SENSITIVE_KEY_PATTERN =
  /(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH|DSN|DATABASE_URL)/i;

const URI_CREDENTIALS_PATTERN =
  /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^:\s/@]+):([^@\s/]+)@/g;

const LOG_KEY_VALUE_PATTERN =
  /\b([A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH|DSN|DATABASE_URL)[A-Z0-9_]*)\s*([=:])\s*(?:"([^"]*)"|'([^']*)'|(?!Bearer\b)([^\s,;]+))/gi;

const BEARER_PATTERN = /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{8,})/gi;

/**
 * Returns true if an environment variable or config key name matches a known secret pattern.
 */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

/**
 * Redacts embedded credentials in URIs such as `postgres://user:pass@host/db`.
 */
export function redactUriCredentials(value: string): string {
  return value.replace(URI_CREDENTIALS_PATTERN, `$1$2:${REDACTED}@`);
}

/**
 * Redacts sensitive values from a Docker Compose environment map.
 */
export function redactEnvMap(
  env: Record<string, string | null | undefined>,
): Record<string, string | null> {
  const result: Record<string, string | null> = {};

  for (const [key, value] of Object.entries(env)) {
    if (value === null || value === undefined) {
      result[key] = null;
      continue;
    }

    result[key] = isSensitiveKey(key) ? REDACTED : redactUriCredentials(value);
  }

  return result;
}

/**
 * Redacts inline secrets, key-value credentials, bearer tokens, and URI passwords from log text.
 */
export function redactLogText(text: string): string {
  return text
    .replace(URI_CREDENTIALS_PATTERN, `$1$2:${REDACTED}@`)
    .replace(BEARER_PATTERN, `$1${REDACTED}`)
    .replace(
      LOG_KEY_VALUE_PATTERN,
      (_match, key: string, sep: string, dq?: string, sq?: string) => {
        if (dq !== undefined) {
          return `${key}${sep}"${REDACTED}"`;
        }
        if (sq !== undefined) {
          return `${key}${sep}'${REDACTED}'`;
        }
        return `${key}${sep}${REDACTED}`;
      },
    );
}
