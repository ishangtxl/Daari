import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allJobs, catalogVersion } from "../lib/server/match";

let dir: string;
const shipped = () => allJobs().length;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "daari-catalog-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("job catalog", () => {
  it("reads CATALOG_PATH, and reads it again when the file changes", () => {
    const file = path.join(dir, "jobs.json");
    writeFileSync(file, JSON.stringify([{ id: "a" }]));
    vi.stubEnv("CATALOG_PATH", file);
    expect(allJobs().map((job) => job.id)).toEqual(["a"]);
    const before = catalogVersion();

    writeFileSync(file, JSON.stringify([{ id: "a" }, { id: "b" }]));
    utimesSync(file, new Date(), new Date(Date.now() + 5000)); // Some filesystems keep mtimes to the second.
    expect(allJobs().map((job) => job.id)).toEqual(["a", "b"]);
    expect(catalogVersion()).not.toBe(before);
  });

  it("uses the catalog in the repo when CATALOG_PATH is missing", () => {
    vi.stubEnv("CATALOG_PATH", path.join(dir, "missing.json"));
    expect(allJobs().length).toBeGreaterThan(100);
    vi.stubEnv("CATALOG_PATH", "");
    expect(shipped()).toBeGreaterThan(100);
  });
});
