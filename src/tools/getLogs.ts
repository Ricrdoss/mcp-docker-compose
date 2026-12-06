import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { redactLogText } from "../docker/redactor.js";
import {
  type ExecFileLike,
  runCompose,
  validateSafeArg,
} from "../docker/runner.js";

const DEFAULT_TAIL = 100;
const MAX_LOG_CHARS = 20_000;
const ERROR_LINE_PATTERN = /error|exception|fatal|panic|failed/i;

export const getLogsInputSchema = z.object({
  service: z
    .string()
    .optional()
    .describe("Optional service name to filter logs for a single service."),
  tail: z
    .number()
    .int()
    .min(1)
    .max(500)
    .default(DEFAULT_TAIL)
    .describe("Number of trailing log lines to fetch per service (1-500, default 100)."),
  errorsOnly: z
    .boolean()
    .default(false)
    .describe(
      "When true, filter log lines to those matching error/exception/fatal/panic/failed.",
    ),
  composeFile: z
    .string()
    .optional()
    .describe("Optional path to a specific compose file (passed via -f)."),
  cwd: z
    .string()
    .optional()
    .describe("Working directory where the Docker Compose project lives."),
});

export type GetLogsInput = z.input<typeof getLogsInputSchema>;

export interface GetLogsResult {
  logs: string;
  truncated: boolean;
  lineCount: number;
}

/**
 * Redacts secrets, optionally filters for error lines, and truncates to 20,000 characters.
 */
export function processLogs(
  rawLogs: string,
  errorsOnly: boolean,
): GetLogsResult {
  const redacted = redactLogText(rawLogs);
  let lines = redacted.split(/\r?\n/);

  if (errorsOnly) {
    lines = lines.filter((line) => ERROR_LINE_PATTERN.test(line));
  }

  // Drop a single trailing empty line produced by trailing newline
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  const joined = lines.join("\n");
  if (joined.length <= MAX_LOG_CHARS) {
    return {
      logs: joined,
      truncated: false,
      lineCount: lines.length,
    };
  }

  const notice = "...[truncated earlier logs to fit 20,000 character limit]\n";
  const sliceLen = MAX_LOG_CHARS - notice.length;
  const truncatedText = notice + joined.slice(-sliceLen);

  return {
    logs: truncatedText,
    truncated: true,
    lineCount: lines.length,
  };
}

export async function getLogs(
  input: GetLogsInput,
  execImpl?: ExecFileLike,
): Promise<GetLogsResult> {
  const parsed = getLogsInputSchema.parse(input);
  const args = ["logs", "--no-color", "--tail", String(parsed.tail)];

  if (parsed.service !== undefined && parsed.service.trim().length > 0) {
    args.push(validateSafeArg(parsed.service, "service"));
  }

  const { stdout } = await runCompose(
    args,
    { cwd: parsed.cwd, composeFile: parsed.composeFile },
    execImpl,
  );

  return processLogs(stdout, parsed.errorsOnly);
}

export function registerGetLogsTool(server: McpServer): void {
  server.registerTool(
    "compose_get_logs",
    {
      title: "Get Docker Compose Logs",
      description:
        "Fetch recent Docker Compose logs with automatic secret redaction, optional error filtering, and 20,000-char safety truncation.",
      inputSchema: getLogsInputSchema,
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      try {
        const result = await getLogs(args);
        const header = result.logs
          ? result.logs
          : "(no matching log lines)";
        return {
          content: [{ type: "text", text: header }],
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
