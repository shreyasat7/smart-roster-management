import { prisma } from "./db";

/**
 * Every write the ops team makes goes through here. The roster is a document
 * people are accountable for - "who moved Swati off the 14th, and when" has to
 * be answerable months later - so the audit trail is written in the same
 * request as the change rather than reconstructed from roster versions.
 */
export async function writeAudit(entry: {
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  before?: unknown;
  after?: unknown;
  actor?: string;
}) {
  await prisma.auditLog.create({
    data: {
      actor: entry.actor ?? process.env.OPS_ACTOR_NAME ?? "ops.manager",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      beforeJson: entry.before === undefined ? null : JSON.stringify(entry.before),
      afterJson: entry.after === undefined ? null : JSON.stringify(entry.after),
    },
  });
}
