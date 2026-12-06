import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { redactEnvMap } from "../docker/redactor.js";
import {
  DockerComposeError,
  type ExecFileLike,
  runCompose,
  validateSafeArg,
} from "../docker/runner.js";

export const inspectComposeInputSchema = z.object({
  service: z
    .string()
    .optional()
    .describe("Optional service name to inspect. Omit to inspect all services."),
  composeFile: z
    .string()
    .optional()
    .describe("Optional path to a specific compose file (passed via -f)."),
  cwd: z
    .string()
    .optional()
    .describe("Working directory where the Docker Compose project lives."),
});

export type InspectComposeInput = z.infer<typeof inspectComposeInputSchema>;

interface RawPort {
  mode?: string;
  target?: number;
  published?: string | number;
  protocol?: string;
}

interface RawServiceConfig {
  image?: string;
  environment?: Record<string, string | null | undefined>;
  ports?: Array<string | RawPort>;
  depends_on?: Record<string, { condition?: string }> | string[];
}

interface RawComposeConfig {
  services?: Record<string, RawServiceConfig>;
}

export interface InspectedServiceConfig {
  image: string | null;
  environment: Record<string, string | null>;
  ports: string[];
  depends_on: Record<string, string>;
}

function normalizePorts(rawPorts: RawServiceConfig["ports"]): string[] {
  if (!Array.isArray(rawPorts)) {
    return [];
  }
  return rawPorts.map((p) => {
    if (typeof p === "string") {
      return p;
    }
    const proto = p.protocol ?? "tcp";
    const target = p.target ?? "";
    if (p.published !== undefined && p.published !== "") {
      return `${p.published}:${target}/${proto}`;
    }
    return `${target}/${proto}`;
  });
}

function normalizeDependsOn(
  rawDeps: RawServiceConfig["depends_on"],
): Record<string, string> {
  if (!rawDeps) {
    return {};
  }
  if (Array.isArray(rawDeps)) {
    const out: Record<string, string> = {};
    for (const dep of rawDeps) {
      out[dep] = "service_started";
    }
    return out;
  }
  const out: Record<string, string> = {};
  for (const [name, cfg] of Object.entries(rawDeps)) {
    out[name] = cfg?.condition ?? "service_started";
  }
  return out;
}

/**
 * Parses `docker compose config --format json` output and redacts secrets.
 */
export function parseComposeConfig(
  stdout: string,
  service?: string,
): Record<string, InspectedServiceConfig> {
  const parsed = JSON.parse(stdout) as RawComposeConfig;
  const allServices = parsed.services ?? {};

  const targetNames = service ? [service] : Object.keys(allServices);
  const result: Record<string, InspectedServiceConfig> = {};

  for (const name of targetNames) {
    const svc = allServices[name];
    if (!svc) {
      throw new DockerComposeError(
        `Service '${name}' was not found in the Docker Compose configuration.`,
        "INVALID_ARGUMENT",
      );
    }

    result[name] = {
      image: svc.image ?? null,
      environment: redactEnvMap(svc.environment ?? {}),
      ports: normalizePorts(svc.ports),
      depends_on: normalizeDependsOn(svc.depends_on),
    };
  }

  return result;
}

export async function inspectComposeConfig(
  input: InspectComposeInput,
  execImpl?: ExecFileLike,
): Promise<{ services: Record<string, InspectedServiceConfig> }> {
  const targetService =
    input.service !== undefined && input.service.trim().length > 0
      ? validateSafeArg(input.service, "service")
      : undefined;

  const { stdout } = await runCompose(
    ["config", "--format", "json"],
    { cwd: input.cwd, composeFile: input.composeFile },
    execImpl,
  );

  return {
    services: parseComposeConfig(stdout, targetService),
  };
}

export function registerInspectComposeTool(server: McpServer): void {
  server.registerTool(
    "compose_inspect_config",
    {
      title: "Inspect Docker Compose Config",
      description:
        "Inspect resolved Docker Compose service configuration (image, redacted environment variables, ports, and depends_on).",
      inputSchema: inspectComposeInputSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await inspectComposeConfig(args);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: "text", text: message }],
        };
      }
    },
  );
}
