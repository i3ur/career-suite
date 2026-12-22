import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataFolder, dataRootOf } from "@career/core";
import { expect, test } from "vitest";
import { runCv } from "../src/cli.ts";
import { loadCvModelSettings, summarySettings } from "../src/model-settings.ts";
import { deps } from "./helpers.ts";

test("models init validates the file before installing it and protects existing settings", async () => {
  const d = deps();
  const root = dataRootOf(d.cvsDir());
  const file = dataFolder(root).models;
  const source = join(root, "import.toml");
  const output: string[] = [];
  const io = { out: (_message: string) => {}, err: (message: string) => output.push(message) };
  const install = () => runCv(["models", "init", "--file", source], d, io);

  writeFileSync(source, '[cv.review]\nmodel = "unknown"\n');
  expect(await install()).toBe(1);
  expect(output.at(-1)).toContain("cv.review.model");
  expect(existsSync(file)).toBe(false);

  const first = '[cv.review]\nmodel = "gpt-6.3-astra"\neffort = "medium"\n';
  writeFileSync(source, first);
  expect(await install()).toBe(0);
  expect(loadCvModelSettings(root, {}).resolve("cv.review")).toEqual({ model: "gpt-6.3-astra", effort: "medium" });

  writeFileSync(source, '[cv.review]\nmodel = "gpt-6.2-sol"\n');
  expect(await install()).toBe(1);
  expect(output.at(-1)).toContain("already exists");
  expect(readFileSync(file, "utf8")).toBe(first);
});

test("missing configuration preserves defaults and legacy environment settings", () => {
  const root = dataRootOf(deps().cvsDir());
  const { resolve, hasFile } = loadCvModelSettings(root, {});
  expect(hasFile).toBe(false);
  expect(summarySettings(resolve)).toEqual({
    writer: { model: "claude-opus-5-5", effort: "high" },
    editor: { model: "claude-opus-5-5", effort: "medium" },
  });
  expect(resolve("cv.review")).toEqual({ model: "claude-opus-5-5", effort: "medium" });
  expect(resolve("cv.critique")).toEqual({ model: "claude-opus-5-5", effort: "high" });
  expect(() => resolve("cv.summary.evaluator")).toThrow("Choose a model");
  expect(resolve("cv.summary.evaluator", { model: "gpt-6.2-sol" })).toEqual({ model: "gpt-6.2-sol", effort: "medium" });

  const env = { REVIEW_MODEL: "claude-sonnet-5-5" };
  const legacy = loadCvModelSettings(root, env).resolve;
  expect(legacy("cv.summary.writer").model).toBe(env.REVIEW_MODEL);
  expect(legacy("cv.critique").model).toBe(env.REVIEW_MODEL);
  expect(legacy("cv.review").model).toBe(env.REVIEW_MODEL);
  const review = loadCvModelSettings(root, { REVIEW_MODEL: "gpt-6.2-sol" }).resolve;
  expect(() => review("cv.review")).toThrow("REVIEW_MODEL must be a supported Claude model");
  expect(review("cv.review", { model: "gpt-6.3-astra" }).model).toBe("gpt-6.3-astra");
});

test("resolves model and effort independently and reloads the file for the next operation", () => {
  const root = dataRootOf(deps().cvsDir());
  const file = dataFolder(root).models;
  writeFileSync(file, `
    [cv.summary.writer]
    model = "gpt-6.3-astra"
    effort = "low"
    [cv.summary.editor]
    model = "claude-opus-5-5"
    effort = "medium"
    [cv.summary.evaluator]
    model = "gpt-6.2-sol"
    effort = "low"
    [cv.review]
    model = "gpt-6.3-astra"
    effort = "high"
    [cv.critique]
    model = "claude-opus-5-5"
    effort = "low"
  `);
  const env = { REVIEW_MODEL: "claude-sonnet-5-5" };
  const { resolve, hasFile } = loadCvModelSettings(root, env);
  expect(hasFile).toBe(true);
  expect(summarySettings(resolve)).toEqual({
    writer: { model: "gpt-6.3-astra", effort: "low" },
    editor: { model: "claude-opus-5-5", effort: "medium" },
  });
  expect(resolve("cv.review")).toEqual({ model: "claude-sonnet-5-5", effort: "high" });
  expect(loadCvModelSettings(root, {}).resolve("cv.review")).toEqual({ model: "gpt-6.3-astra", effort: "high" });
  expect(resolve("cv.summary.evaluator")).toEqual({ model: "gpt-6.2-sol", effort: "low" });
  expect(resolve("cv.critique")).toEqual({ model: "claude-opus-5-5", effort: "low" });

  const withEnv = loadCvModelSettings(root, { ...env, CV_SUMMARY_MODEL: "gpt-6.2-sol" }).resolve;
  expect(summarySettings(withEnv)).toEqual({
    writer: { model: "gpt-6.2-sol", effort: "low" },
    editor: { model: "gpt-6.2-sol", effort: "medium" },
  });
  expect(summarySettings(withEnv, { model: "claude-sonnet-5-5", effort: "high" })).toEqual({
    writer: { model: "claude-sonnet-5-5", effort: "high" },
    editor: { model: "claude-sonnet-5-5", effort: "high" },
  });

  writeFileSync(file, '[cv.summary.writer]\neffort = "high"\n');
  expect(resolve("cv.summary.writer")).toEqual({ model: "gpt-6.3-astra", effort: "low" });
  expect(loadCvModelSettings(root, env).resolve("cv.summary.writer")).toEqual({ model: "claude-sonnet-5-5", effort: "high" });
});

test.each([
  ['[cv.summary.writer', /models\.toml/],
  ['[defaults]\nmodel = "gpt-6.3-astra"', /root.*defaults/],
  ['[cv.summary.edtior]\neffort = "low"', /cv\.summary.*edtior/],
  ['[cv.review]\nmodel = "unknown"', /cv\.review\.model/],
  ['[cv.review]\neffort = "extreme"', /cv\.review\.effort/],
  ['[cv.critique]\nmodel = "unknown"', /cv\.critique\.model/],
])("reports invalid model configuration %s", (toml, message) => {
  const root = dataRootOf(deps().cvsDir());
  writeFileSync(dataFolder(root).models, toml);
  expect(() => loadCvModelSettings(root, {})).toThrow(message);
});

test("validates a one-off critique model and keeps its configured effort", () => {
  const root = dataRootOf(deps().cvsDir());
  writeFileSync(dataFolder(root).models, '[cv.critique]\nmodel = "gpt-6.3-astra"\neffort = "low"\n');
  const { resolve } = loadCvModelSettings(root, {});
  expect(resolve("cv.critique")).toEqual({ model: "gpt-6.3-astra", effort: "low" });
  expect(() => resolve("cv.critique", { model: "unknown" })).toThrow("Expected a supported Claude or GPT model ID");
  expect(resolve("cv.critique", { model: "claude-sonnet-5-5" })).toEqual({ model: "claude-sonnet-5-5", effort: "low" });
});
