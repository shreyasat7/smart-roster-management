import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

/**
 * Uniform HTTP envelope for every route in the app.
 *
 * Every handler returns either `{ ok: true, data }` or
 * `{ ok: false, error: { message, details? } }`, so the client has exactly one
 * shape to deal with and never has to guess whether a 200 body is a payload or
 * an error description.
 */
export type ApiOk<T> = { ok: true; data: T };
export type ApiErr = { ok: false; error: { message: string; details?: unknown } };

export function ok<T>(data: T, status = 200) {
  return NextResponse.json<ApiOk<T>>({ ok: true, data }, { status });
}

export function fail(message: string, status = 400, details?: unknown) {
  return NextResponse.json<ApiErr>({ ok: false, error: { message, details } }, { status });
}

/** A deliberate, user-facing failure with a chosen status code. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string, details?: unknown) =>
  new HttpError(409, message, details);
export const badRequest = (message: string, details?: unknown) =>
  new HttpError(400, message, details);

/**
 * Wraps a handler so no route has to repeat try/catch. Zod failures become 422
 * with the field-level detail the forms need; Prisma's unique-constraint error
 * becomes a 409 that names the field, because "P2002" means nothing to a user.
 */
export function handler<A extends unknown[]>(
  fn: (req: Request, ...rest: A) => Promise<NextResponse>,
): (req: Request, ...rest: A) => Promise<NextResponse> {
  return async (req: Request, ...rest: A) => {
    try {
      return await fn(req, ...rest);
    } catch (e) {
      if (e instanceof ZodError) {
        return fail("Some fields need attention", 422, fieldErrors(e));
      }
      if (e instanceof HttpError) {
        return fail(e.message, e.status, e.details);
      }
      const prisma = e as { code?: string; meta?: { target?: unknown; field_name?: unknown } };
      if (prisma.code === "P2002") {
        const target = Array.isArray(prisma.meta?.target)
          ? (prisma.meta.target as string[]).join(", ")
          : String(prisma.meta?.target ?? "value");
        return fail(`A record with this ${target} already exists`, 409);
      }
      if (prisma.code === "P2003" || prisma.code === "P2014") {
        return fail(
          "That change would break a link to another record. Remove the dependent records first.",
          409,
        );
      }
      if (prisma.code === "P2025") {
        return fail("Record not found", 404);
      }
      console.error("[api] unhandled", e);
      return fail(e instanceof Error ? e.message : "Unexpected server error", 500);
    }
  };
}

/** `{ "fieldName": "message" }`, which is what a form needs to show errors inline. */
export function fieldErrors(e: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of e.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  return schema.parse(raw);
}

export function query(req: Request) {
  return new URL(req.url).searchParams;
}

/** `?month=2026-03`, validated here so no handler has to. */
export function monthParam(req: Request, required = true): string | null {
  const month = query(req).get("month");
  if (!month) {
    if (required) throw badRequest("A `month` query parameter (YYYY-MM) is required");
    return null;
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw badRequest(`"${month}" is not a valid month. Use YYYY-MM, for example 2026-03.`);
  }
  return month;
}
