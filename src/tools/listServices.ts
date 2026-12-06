import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import {
  type ExecFileLike,
  runCompose,
} from "../docker/runner.js";

export const listServicesInputSchema = z.object({
  composeFile: z
    .string()
    .optional()
    .describe("Optional path to a specific compose file (passed via -f)."),
  cwd: z
    .string()
    .optional()
    .describe("Working directory where the Docker Compose project lives."),
});

export type ListServicesInput = z.infer<typeof listServicesInputSchema>;

interface RawPublisher {
  URL?: string;
  TargetPort?: number;
  PublishedPort?: number;
  Protocol?: string;
}

interface RawComposePsEntry {
  Service?: string;
  Name?: string;
  State?: string;
  Status?: string;
  Health?: string;
  Publishers?: RawPublisher[];
}

export interface ServiceInfo {
  service: string;
  containerName: string;
  state: string;
  status: string;
  health: string;
  ports: string[];
}

function formatPublisher(pub: RawPublisher): string {
  const proto = pub.Protocol ?? "tcp";
  const target = pub.TargetPort ?? 0;
  if (pub.PublishedPort && pub.PublishedPort > 0) {
    const host = pub.URL ? `${pub.URL}:` : "";
    return `${host}${pub.PublishedPort}->${target}/${proto}`;
  }
  return `${target}/${proto}`;
}

function normalizeEntry(raw: RawComposePsEntry): ServiceInfo {
  const ports = Array.isArray(raw.Publishers)
    ? Array.from(new Set(raw.Publishers.map(formatPublisher)))
    : [];

  return {
    service: raw.Service ?? "",
    containerName: raw.Name ?? "",
    state: raw.State ?? "unknown",
    status: raw.Status ?? "",
    health: raw.Health ?? "",
    ports,
  };
}

/**
 * Parses `docker compose ps --format json` output (supports both NDJSON and JSON arrays).
 */
export function parseComposePsOutput(stdout: string): ServiceInfo[] {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as RawComposePsEntry[];
    return Array.isArray(parsed) ? parsed.map(normalizeEntry) : [];
  }

  const services: ServiceInfo[] = [];
  for (const line of trimmed.split(/\r?\n/)) {
    const lineTrimmed = line.trim();
    if (!lineTrimmed) {
      continue;
    }
    const entry = JSON.parse(lineTrimmed) as RawComposePsEntry;
    services.push(normalizeEntry(entry));
  }
  return services;
}

export async function listServices(
  input: ListServicesInput,
  execImpl?: ExecFileLike,
): Promise<{ services: ServiceInfo[] }> {
  const { stdout } = await runCompose(
    ["ps", "--format", "json"],
    { cwd: input.cwd, composeFile: input.composeFile },
    execImpl,
  );
  return { services: parseComposePsOutput(stdout) };
}

export function registerListServicesTool(server: McpServer): void {
  server.registerTool(
    "compose_list_services",
    {
      title: "List Docker Compose Services",
      description:
        "List local Docker Compose services with their state, health status, and published ports.",
      inputSchema: listServicesInputSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await listServices(args);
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
