/**
 * Point the integration tests at a throwaway database.
 *
 * These tests publish rosters, apply manual edits and roll versions back, so
 * they must never touch the development database: a test that quietly
 * approves somebody's leave would make the next demo lie. The file is created
 * fresh, migrated and seeded before the suite runs.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "roster-test-"));
const dbPath = path.join(dir, "test.db");
process.env.DATABASE_URL = `file:${dbPath}`;

const env = { ...process.env, DATABASE_URL: process.env.DATABASE_URL };
// The file is newly created in a temp directory, so a plain push is enough:
// there is nothing to reset and no reset flag is used.
execFileSync("npx", ["prisma", "db", "push", "--skip-generate"], { env, stdio: "pipe" });
execFileSync("npx", ["tsx", "prisma/seed.ts"], { env, stdio: "pipe" });

export function teardown() {
  rmSync(dir, { recursive: true, force: true });
}
