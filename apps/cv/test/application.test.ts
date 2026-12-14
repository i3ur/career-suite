import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { applicationFolder, companyFolderName } from "../src/application.ts";

test("the application folder: the one with the job's description file, else the company's name", () => {
  const root = mkdtempSync(join(tmpdir(), "apps-"));
  const deps = { applicationsDir: () => root };
  const job = { title: "Lead", company: "Harbor Lane Interactive" };
  expect(companyFolderName("Harbor Lane Interactive")).toBe("harbor-lane-interactive");
  expect(applicationFolder(job, deps)).toBeUndefined();
  mkdirSync(join(root, "harbor-lane-interactive"));
  expect(applicationFolder(job, deps)).toBe("harbor-lane-interactive");
  mkdirSync(join(root, "hli", "job"), { recursive: true });
  writeFileSync(join(root, "hli", "job", "Lead at Harbor Lane Interactive.md"), "posting");
  expect(applicationFolder(job, deps)).toBe("hli");
  expect(applicationFolder(job, { applicationsDir: () => join(root, "none") })).toBeUndefined();
});

test("a job title's punctuation doesn't have to match the file name's", () => {
  const root = mkdtempSync(join(tmpdir(), "apps-"));
  const deps = { applicationsDir: () => root };
  mkdirSync(join(root, "harbor", "job"), { recursive: true });
  writeFileSync(join(root, "harbor", "job", "Engineer (m-f-d) at Harbor AG.md"), "posting");
  expect(applicationFolder({ title: "Engineer (m/f/d)", company: "Harbor AG" }, deps)).toBe("harbor");
  expect(applicationFolder({ title: "Engineer", company: "Harbor AG" }, deps)).toBeUndefined();
});
