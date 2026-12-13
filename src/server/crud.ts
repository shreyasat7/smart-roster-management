import type { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { handler, notFound, ok, parseBody, query } from "./http";
import { writeAudit } from "./audit";

/**
 * A small REST factory for the reference data.
 *
 * Fourteen entities need the same five operations with the same envelope,
 * validation, audit trail and error mapping. Writing that out fourteen times
 * invites the copies to drift - one forgets the audit write, another returns a
 * bare array - so the shape lives here once and each route file states only
 * what is genuinely different about its entity.
 *
 * The roster endpoints deliberately do NOT use this: generate, validate,
 * publish and manual-edit each have real domain logic and live in
 * `rosterService.ts`.
 */

type Row = Record<string, unknown> & { id: string };

interface Delegate {
  findMany(args?: unknown): Promise<Row[]>;
  findUnique(args: unknown): Promise<Row | null>;
  create(args: unknown): Promise<Row>;
  update(args: unknown): Promise<Row>;
  delete(args: unknown): Promise<Row>;
  count(args?: unknown): Promise<number>;
}

export interface ResourceConfig<C, U> {
  /** Lower-case entity name used in audit rows, e.g. "employee". */
  entity: string;
  /** Human label used in messages the user reads. */
  label: string;
  delegate: Delegate;
  createSchema: ZodType<C>;
  updateSchema: ZodType<U>;
  include?: unknown;
  orderBy?: unknown;
  /** Translate query-string filters into a Prisma `where`. */
  where?: (params: URLSearchParams) => Record<string, unknown>;
  /** One line describing a row, for the audit trail. */
  describe?: (row: Row) => string;
  /**
   * Runs before a delete. Throw an HttpError to refuse, or perform the
   * detaching a delete needs (nulling a pod lead, for instance).
   */
  beforeDelete?: (row: Row) => Promise<void>;
  /** Runs after a successful create or update, inside the same request. */
  afterWrite?: (row: Row) => Promise<void>;
}

export interface Resource {
  list: (req: Request) => Promise<NextResponse>;
  create: (req: Request) => Promise<NextResponse>;
  get: (req: Request, ctx: RouteCtx) => Promise<NextResponse>;
  update: (req: Request, ctx: RouteCtx) => Promise<NextResponse>;
  remove: (req: Request, ctx: RouteCtx) => Promise<NextResponse>;
}

export type RouteCtx = { params: Promise<{ id: string }> };

export function resource<C, U>(cfg: ResourceConfig<C, U>): Resource {
  const describe = cfg.describe ?? ((row: Row) => String(row.name ?? row.code ?? row.id));

  const load = async (id: string): Promise<Row> => {
    const row = await cfg.delegate.findUnique({ where: { id }, include: cfg.include });
    if (!row) throw notFound(cfg.label);
    return row;
  };

  return {
    list: handler(async (req) => {
      const params = query(req);
      const where = cfg.where?.(params) ?? {};
      const [rows, total] = await Promise.all([
        cfg.delegate.findMany({ where, include: cfg.include, orderBy: cfg.orderBy }),
        cfg.delegate.count({ where }),
      ]);
      return ok({ items: rows, total });
    }),

    create: handler(async (req) => {
      const body = await parseBody(req, cfg.createSchema);
      const row = await cfg.delegate.create({
        data: body as Record<string, unknown>,
        include: cfg.include,
      });
      await cfg.afterWrite?.(row);
      await writeAudit({
        action: "CREATE",
        entityType: cfg.entity,
        entityId: row.id,
        summary: `Created ${cfg.label.toLowerCase()} ${describe(row)}`,
        after: body,
      });
      return ok(row, 201);
    }),

    get: handler(async (_req, ctx) => {
      const { id } = await ctx.params;
      return ok(await load(id));
    }),

    update: handler(async (req, ctx) => {
      const { id } = await ctx.params;
      const before = await load(id);
      const body = await parseBody(req, cfg.updateSchema);
      const row = await cfg.delegate.update({
        where: { id },
        data: body as Record<string, unknown>,
        include: cfg.include,
      });
      await cfg.afterWrite?.(row);
      await writeAudit({
        action: "UPDATE",
        entityType: cfg.entity,
        entityId: id,
        summary: `Updated ${cfg.label.toLowerCase()} ${describe(row)}`,
        before: pickChanged(before, body as Record<string, unknown>),
        after: body,
      });
      return ok(row);
    }),

    remove: handler(async (_req, ctx) => {
      const { id } = await ctx.params;
      const row = await load(id);
      await cfg.beforeDelete?.(row);
      await cfg.delegate.delete({ where: { id } });
      await writeAudit({
        action: "DELETE",
        entityType: cfg.entity,
        entityId: id,
        summary: `Deleted ${cfg.label.toLowerCase()} ${describe(row)}`,
        before: row,
      });
      return ok({ id, deleted: true });
    }),
  };
}

/** Only record the fields the request actually touched, so diffs stay readable. */
function pickChanged(before: Row, body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(body)) {
    if (key in before) out[key] = before[key];
  }
  return out;
}

/** `?status=ACTIVE&podId=x` style filters, ignoring blanks. */
export function filters(
  params: URLSearchParams,
  keys: string[],
): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  for (const key of keys) {
    const value = params.get(key);
    if (value != null && value !== "" && value !== "all") where[key] = value;
  }
  const search = params.get("q")?.trim();
  if (search) {
    where.OR = [{ name: { contains: search } }, { code: { contains: search } }];
  }
  return where;
}
