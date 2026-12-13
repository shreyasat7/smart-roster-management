import { z } from "zod";
import { prisma } from "@/server/db";
import { badRequest, conflict, handler, notFound, ok, parseBody } from "@/server/http";
import { writeAudit } from "@/server/audit";
import { currentRosterId, resolveSnapshot } from "@/server/rosterService";
import { analyseBlastRadius } from "@/core/analytics/blastRadius";
import { monthDates } from "@/core/calendar";

const body = z.object({
  status: z.enum(["APPROVED", "REJECTED", "CANCELLED"]),
  note: z.string().trim().max(500).optional(),
});

/**
 * Approve or reject a leave request, and say what it does to the roster.
 *
 * Approving leave is the change that most often breaks a roster in this
 * business - the sole owner of a brand going away takes a client's cover with
 * them. So the decision is applied and the response carries the blast radius
 * over the affected dates, computed against the roster currently in force.
 * The manager finds out immediately, in the same action, instead of
 * discovering it when the month starts.
 */
export const POST = handler(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const { status, note } = await parseBody(req, body);

  const leave = await prisma.leaveRequest.findUnique({
    where: { id },
    include: { employee: { select: { id: true, name: true, empCode: true } } },
  });
  if (!leave) throw notFound("Leave request");
  if (leave.status === status) throw conflict(`This request is already ${status.toLowerCase()}.`);
  if (leave.status !== "PENDING" && status === "APPROVED") {
    throw conflict(
      `This request was already ${leave.status.toLowerCase()}. Reopen it as a new request ` +
        `rather than changing a closed decision.`,
    );
  }

  const updated = await prisma.leaveRequest.update({
    where: { id },
    data: { status, reason: note ? `${leave.reason ?? ""}${leave.reason ? " | " : ""}${note}` : leave.reason },
  });

  // Which months does this leave touch, and is any of them rostered?
  const months = [...new Set([leave.startDate.slice(0, 7), leave.endDate.slice(0, 7)])];
  const impacts: unknown[] = [];

  if (status === "APPROVED") {
    for (const month of months) {
      const rosterId = await currentRosterId(month);
      if (!rosterId) continue;
      const { roster, snapshot, ctx: sched } = await resolveSnapshot({ rosterId });
      const dates = monthDates(month).filter(
        (d) => d >= leave.startDate && d <= leave.endDate,
      );
      if (dates.length === 0) continue;
      const radius = analyseBlastRadius(sched, snapshot, leave.employeeId, dates);
      impacts.push({
        month,
        rosterId: roster.id,
        rosterStatus: roster.status,
        rosterVersion: roster.version,
        headline: radius.headline,
        summary: radius.summary,
        cells: radius.cells,
        affectedBrandNames: radius.affectedBrandNames,
        /** The roster on file no longer reflects this approval. */
        rosterNeedsRegeneration: !radius.summary.safe,
      });
    }
  }

  const breaks = impacts.filter((i) => (i as { summary: { safe: boolean } }).summary.safe === false);
  await writeAudit({
    action: status === "APPROVED" ? "APPROVE_LEAVE" : `${status}_LEAVE`,
    entityType: "leaveRequest",
    entityId: id,
    summary:
      `${status[0]}${status.slice(1).toLowerCase()} ${leave.type.toLowerCase()} leave for ` +
      `${leave.employee.name} (${leave.startDate} to ${leave.endDate})` +
      (breaks.length ? ` - leaves client cover at risk, roster needs regenerating` : ""),
    before: { status: leave.status },
    after: { status, impactedMonths: months },
  });

  return ok({
    leave: updated,
    employee: leave.employee,
    impacts,
    /** True when at least one rostered month can no longer be covered as-is. */
    requiresAttention: breaks.length > 0,
    message:
      status !== "APPROVED"
        ? `Request ${status.toLowerCase()}.`
        : impacts.length === 0
          ? "Approved. No roster has been generated for these dates yet, so nothing to re-check."
          : breaks.length > 0
            ? "Approved, but this leaves client coverage at risk. Review the impact below and regenerate the roster."
            : "Approved. The roster in force absorbs this absence without losing coverage.",
  });
});

/** A rejected request can be reopened by PATCHing the leave itself back to PENDING. */
export const GET = handler(async (_req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const leave = await prisma.leaveRequest.findUnique({ where: { id } });
  if (!leave) throw notFound("Leave request");
  if (!leave.startDate) throw badRequest("Leave request has no dates");
  return ok({ id: leave.id, status: leave.status });
});
