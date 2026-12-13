import { prisma } from "@/server/db";
import { handler, ok } from "@/server/http";

/** Liveness plus a quick census, so a deployment can be checked at a glance. */
export const GET = handler(async () => {
  const [employees, brands, brandProcesses, rosters] = await Promise.all([
    prisma.employee.count(),
    prisma.brand.count(),
    prisma.brandProcess.count(),
    prisma.roster.count(),
  ]);
  return ok({
    status: "ok",
    database: "reachable",
    seeded: employees > 0 && brandProcesses > 0,
    counts: { employees, brands, brandProcesses, rosters },
    time: new Date().toISOString(),
  });
});
