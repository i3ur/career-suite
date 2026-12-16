import { expect, test, vi } from "vitest";
import { z } from "zod";
import { isModelId } from "../src/models.ts";
import { generateStructured, isStructuredModel } from "../src/structured.ts";
import { runCodexCli } from "../src/codex-cli.ts";

vi.mock("../src/codex-cli.ts", () => ({ runCodexCli: vi.fn() }));

test("GPT runs locally for structured requests and validates the response", async () => {
  const model = "gpt-6.3-astra";
  expect(isStructuredModel(model)).toBe(true);
  expect(isStructuredModel("unknown")).toBe(false);
  expect(isModelId(model)).toBe(false);
  const options = { model, system: "Instructions", prompt: "Text", schema: z.object({ answer: z.boolean() }) } as const;
  const cli = vi.mocked(runCodexCli);
  cli.mockResolvedValueOnce({ output: { answer: true }, model, usage: {} });
  expect(await generateStructured(options)).toMatchObject({ mode: "local", model, output: { answer: true } });
  expect(cli).toHaveBeenCalledWith(expect.objectContaining({ model, prompt: "Text", effort: "medium" }));
  cli.mockResolvedValueOnce({ output: {}, model, usage: {} });
  await expect(generateStructured(options)).rejects.toThrow(z.ZodError);
});
