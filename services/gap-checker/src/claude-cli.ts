import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

// Local mode: run the report through the Claude Code CLI (`claude -p`), which
// uses the developer's logged-in Claude subscription instead of an API key.

export type CliResult = {
  output: unknown;
  model?: string;
  usage: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number };
  /** The CLI's whole JSON answer, for the model call log. */
  raw?: unknown;
};

type CliJson = {
  is_error?: boolean;
  subtype?: string;
  result?: string;
  structured_output?: unknown;
  usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
  modelUsage?: Record<string, { outputTokens?: number }>;
};

// The CLI may also call a small model for side tasks; the report comes from
// the model that wrote the most output.
function mainModel(modelUsage: CliJson["modelUsage"] = {}): string | undefined {
  return Object.entries(modelUsage).sort(([, a], [, b]) => (b.outputTokens ?? 0) - (a.outputTokens ?? 0))[0]?.[0];
}

const TIMEOUT_MS = 5 * 60 * 1000;

export async function runClaudeCli(options: {
  system: string;
  prompt: string;
  jsonSchema: object;
  model?: string;
  effort?: string;
}): Promise<CliResult> {
  const args = [
    "-p",
    "--output-format", "json",
    "--json-schema", JSON.stringify(options.jsonSchema),
    "--system-prompt", options.system,
    // A plain completion: no tools, no MCP servers, no saved session.
    "--tools", "",
    "--strict-mcp-config",
    "--no-session-persistence",
  ];
  if (options.model) args.push("--model", options.model);
  if (options.effort) args.push("--effort", options.effort);

  // Without the key the CLI uses the subscription login, never API billing.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;

  const stdout = await new Promise<string>((resolve, reject) => {
    // A neutral cwd keeps the CLI from loading this repo's CLAUDE.md or settings.
    const child = spawn(process.env.CLAUDE_CLI ?? "claude", args, { cwd: tmpdir(), env, timeout: TIMEOUT_MS });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("error", (e) => reject(new Error(`Could not start the claude CLI: ${e.message}`)));
    child.on("close", (code, signal) => {
      if (signal) reject(new Error(`claude CLI was stopped (${signal})`));
      else if (code !== 0 && !out) reject(new Error(`claude CLI exited with ${code}: ${err.trim().slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(options.prompt);
  });

  const json = JSON.parse(stdout) as CliJson;
  if (json.is_error || json.structured_output === undefined) {
    const why = json.result || json.subtype || "no result";
    throw new Error(`claude CLI returned no report (${json.subtype ?? "unknown"}): ${why.slice(0, 500)}`);
  }
  return {
    output: json.structured_output,
    model: mainModel(json.modelUsage),
    usage: {
      inputTokens:
        (json.usage?.input_tokens ?? 0) +
        (json.usage?.cache_read_input_tokens ?? 0) +
        (json.usage?.cache_creation_input_tokens ?? 0),
      outputTokens: json.usage?.output_tokens,
      cacheReadTokens: json.usage?.cache_read_input_tokens,
    },
    raw: json,
  };
}
