/**
 * Prepare the database, then hand over to the Next.js server.
 *
 * Deployment targets differ in what they give you: a persistent volume that
 * already holds data, or a fresh empty disk on every boot. This makes the
 * first boot work in both cases without a manual step, and does nothing at all
 * on later boots.
 *
 * It never wipes an existing database. Seeding only happens when the schema is
 * empty, and only when AUTO_SEED_IF_EMPTY is not "false".
 */

import { execFileSync } from "node:child_process";

const env = { ...process.env };

function run(cmd: string, args: string[]) {
  execFileSync(cmd, args, { env, stdio: "inherit" });
}

async function main() {
  // Bring the schema up to date. Safe to repeat: no-op when already in sync.
  console.log("[bootstrap] syncing database schema ...");
  run("npx", ["prisma", "db", "push", "--skip-generate", "--accept-data-loss=false"]);

  const { prisma } = await import("../src/server/db");
  try {
    const employees = await prisma.employee.count();
    if (employees > 0) {
      console.log(`[bootstrap] database already holds ${employees} employees; leaving it alone.`);
      return;
    }
    if (process.env.AUTO_SEED_IF_EMPTY === "false") {
      console.log("[bootstrap] database is empty and AUTO_SEED_IF_EMPTY=false; not seeding.");
      return;
    }
    console.log("[bootstrap] database is empty; loading the sample dataset ...");
  } finally {
    await prisma.$disconnect();
  }

  run("npx", ["tsx", "prisma/seed.ts"]);
}

main().catch((err) => {
  console.error("[bootstrap] failed:", err);
  process.exit(1);
});
