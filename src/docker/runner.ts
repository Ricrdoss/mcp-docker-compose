import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export interface ComposeCommandOptions {
  cwd?: string;
  composeFile?: string;
  timeoutMs?: number;
  maxBufferBytes?: number;
}

export interface ComposeCommandResult {
  stdout: string;
  stderr: string;
}

export type ExecFileLike = (
  file: string,
  args: readonly string[],
  options: {
    cwd?: string;
    timeout?: number;
    maxBuffer?: number;
    windowsHide?: boolean;
  },
) => Promise<{ stdout: string; stderr: string }>;

export type DockerComposeErrorCode =
  | "DOCKER_NOT_FOUND"
  | "TIMEOUT"
  | "BUFFER_EXCEEDED"
  | "INVALID_ARGUMENT"
  | "COMMAND_FAILED";

export class DockerComposeError extends Error {
  readonly code: DockerComposeErrorCode;
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(
    message: string,
    code: DockerComposeErrorCode,
    exitCode: number | null = null,
    stderr = "",
  ) {
    super(message);
    this.name = "DockerComposeError";
    this.code = code;
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}

/**
 * Validates that a user-supplied CLI argument (e.g. service name or compose file)
 * is safe to pass to `execFile` and cannot be interpreted as a flag.
 */
export function validateSafeArg(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new DockerComposeError(`${label} must not be empty.`, "INVALID_ARGUMENT");
  }
  if (trimmed.startsWith("-")) {
    throw new DockerComposeError(
      `${label} must not start with '-' (flags are not allowed).`,
      "INVALID_ARGUMENT",
    );
  }
  if (trimmed.includes("\0")) {
    throw new DockerComposeError(
      `${label} contains invalid null byte.`,
      "INVALID_ARGUMENT",
    );
  }
  return trimmed;
}

/**
 * Builds the argument array for `docker compose ...` without shell interpolation.
 */
export function buildComposeArgs(
  subcommandArgs: readonly string[],
  composeFile?: string,
): string[] {
  const args = ["compose"];

  if (composeFile !== undefined && composeFile.trim().length > 0) {
    args.push("-f", validateSafeArg(composeFile, "composeFile"));
  }

  args.push(...subcommandArgs);
  return args;
}

interface ExecErrorShape {
  code?: string | number;
  killed?: boolean;
  signal?: string | null;
  stderr?: string;
  message?: string;
}

function parseExecError(err: unknown, timeoutMs: number): DockerComposeError {
  const e = (err ?? {}) as ExecErrorShape;
  const stderr = typeof e.stderr === "string" ? e.stderr.trim() : "";

  if (e.code === "ENOENT") {
    return new DockerComposeError(
      "Docker CLI ('docker') was not found in PATH. Ensure Docker is installed and running.",
      "DOCKER_NOT_FOUND",
      null,
      stderr,
    );
  }

  if (e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return new DockerComposeError(
      "Docker Compose output exceeded the maximum buffer limit.",
      "BUFFER_EXCEEDED",
      null,
      stderr,
    );
  }

  if (e.killed || e.code === "ETIMEDOUT") {
    return new DockerComposeError(
      `Docker Compose command timed out after ${timeoutMs}ms.`,
      "TIMEOUT",
      null,
      stderr,
    );
  }

  const exitCode = typeof e.code === "number" ? e.code : null;
  const detail = stderr || (typeof e.message === "string" ? e.message : "Unknown error");
  return new DockerComposeError(
    `Docker Compose command failed${exitCode !== null ? ` (exit code ${exitCode})` : ""}: ${detail}`,
    "COMMAND_FAILED",
    exitCode,
    stderr,
  );
}

/**
 * Executes a `docker compose` subcommand via `execFile` (no shell).
 */
export async function runCompose(
  subcommandArgs: readonly string[],
  options: ComposeCommandOptions = {},
  execImpl: ExecFileLike = execFileAsync,
): Promise<ComposeCommandResult> {
  const args = buildComposeArgs(subcommandArgs, options.composeFile);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;

  try {
    const { stdout, stderr } = await execImpl("docker", args, {
      cwd: options.cwd,
      timeout: timeoutMs,
      maxBuffer: maxBufferBytes,
      windowsHide: true,
    });
    return { stdout, stderr };
  } catch (err) {
    if (err instanceof DockerComposeError) {
      throw err;
    }
    throw parseExecError(err, timeoutMs);
  }
}
