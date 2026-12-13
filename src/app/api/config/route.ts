import { prisma } from "@/server/db";
import { handler, ok, parseBody } from "@/server/http";
import { configUpdate } from "@/server/schemas";
import { writeAudit } from "@/server/audit";

const SINGLETON = "singleton";

/** The tunable scheduling rules. One row, so the API is a plain get/patch. */
export const GET = handler(async () => {
  const config = await prisma.ruleConfig.upsert({
    where: { id: SINGLETON },
    create: { id: SINGLETON },
    update: {},
  });
  return ok(config);
});

export const PATCH = handler(async (req) => {
  const body = await parseBody(req, configUpdate);
  const before = await prisma.ruleConfig.findUnique({ where: { id: SINGLETON } });
  const config = await prisma.ruleConfig.upsert({
    where: { id: SINGLETON },
    create: { id: SINGLETON, ...body },
    update: body,
  });
  await writeAudit({
    action: "UPDATE",
    entityType: "ruleConfig",
    entityId: SINGLETON,
    summary: `Updated scheduling rules (${Object.keys(body).join(", ") || "no change"})`,
    before,
    after: body,
  });
  return ok({
    ...config,
    note: "New settings apply to the next roster you generate. Existing rosters keep the rules they were built with.",
  });
});
