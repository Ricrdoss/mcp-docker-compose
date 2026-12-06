import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import {
  type ExecFileLike,
  runCompose,
  validateSafeArg,
} from "../docker/runner.js";

const DEFAULT_TIMEOUT_SECONDS = 10;

export const restartServiceInputSchema = z.object({
  service: z
    .string()
    .min(1)
    .describe("Name of the Docker Compose service to restart."),
  timeoutSeconds: z
    .number()
    .int()
    .min(1)
    .max(120)
    .default(DEFAULT_TIMEOUT_SECONDS)
    .describe("Shutdown timeout in seconds before killing the container (1-120, default 10)."),
  composeFile: z
    .string()
    .optional()
    .describe("Optional path to a specific compose file (passed via -f)."),
  cwd: z
    .string()
    .optional()
    .describe("Working directory where the Docker Compose project lives."),
});

export type RestartServiceInput = z.input<typeof restartServiceInputSchema>;

export interface RestartServiceResult {
  restarted: boolean;
  service: string;
  timeoutSeconds: number;
  output: string;
}

export async function restartService(
  input: RestartServiceInput,
  execImpl?: ExecFileLike,
): Promise<RestartServiceResult> {
  const parsed = restartServiceInputSchema.parse(input);
  const service = validateSafeArg(parsed.service, "service");

  const { stdout, stderr } = await runCompose(
    ["restart", "-t", String(parsed.timeoutSeconds), service],
    {
      cwd: parsed.cwd,
      composeFile: parsed.composeFile,
      timeoutMs: (parsed.timeoutSeconds + 15) * 1000,
    },
    execImpl,
  );

  const output = (stderr || stdout).trim() || `Restarted service '${service}'.`;

  return {
    restarted: true,
    service,
    timeoutSeconds: parsed.timeoutSeconds,
    output,
  };
}

export function registerRestartServiceTool(server: McpServer): void {
  server.registerTool(
    "compose_restart_service",
    {
      title: "Restart Docker Compose Service",
      description:
        "Restart a single Docker Compose service with a configurable graceful shutdown timeout.",
      inputSchema: restartServiceInputSchema,
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await restartService(args);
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
