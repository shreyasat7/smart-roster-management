import { z } from "zod";
import { isValidISODate } from "@/core/calendar";

/**
 * Request validation for every write endpoint.
 *
 * These are deliberately stricter than the database columns. SQLite has no
 * enums and stores every calendar date as TEXT, so without this layer a typo
 * like `calendarType: "WEEKDAYS"` or `date: "03/09/2026"` would persist happily
 * and then quietly produce a wrong roster. Validating at the edge keeps the
 * scheduling core free of defensive parsing.
 */

export const isoDate = z
  .string()
  .refine(isValidISODate, "Use a real calendar date in YYYY-MM-DD form");

export const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM, for example 2026-03");

export const dayOfWeek = z.coerce
  .number()
  .int()
  .min(0, "0 is Sunday and 6 is Saturday")
  .max(6, "0 is Sunday and 6 is Saturday");

const dayList = z
  .string()
  .regex(/^$|^[0-6](,[0-6])*$/, "Use a comma-separated list of weekdays, 0 = Sunday");

const code = z
  .string()
  .trim()
  .min(2, "Needs at least 2 characters")
  .max(32)
  .regex(/^[A-Za-z0-9._-]+$/, "Letters, digits, dot, dash and underscore only");

const name = z.string().trim().min(2, "Needs at least 2 characters").max(120);
const optionalText = z.string().trim().max(2000).optional().nullable();

export const entityStatus = z.enum(["ACTIVE", "INACTIVE"]);
export const calendarType = z.enum([
  "ALL_DAYS_365",
  "ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS",
  "SUNDAY_AND_PUBLIC_HOLIDAYS_OFF",
  "WEEKDAYS_ONLY",
  "CUSTOM",
]);
export const dayType = z.enum([
  "WORK",
  "WEEKLY_OFF",
  "PUBLIC_HOLIDAY",
  "LEAVE",
  "COMP_OFF",
  "UNAVAILABLE",
]);
export const leaveStatus = z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]);
export const leaveType = z.enum(["PLANNED", "SICK", "COMP_OFF", "UNPAID", "EMERGENCY"]);

/** `endDate` before `startDate` is the single most common data-entry slip. */
const orderedRange = (v: { startDate?: string; endDate?: string | null }) =>
  !v.startDate || !v.endDate || v.startDate <= v.endDate;
const rangeMessage = { message: "The end date cannot fall before the start date", path: ["endDate"] };

/*
 * Each entity is declared as a plain shape, then a create schema and an update
 * schema are built from it. Zod will not let a refined object be made partial -
 * rightly, since a cross-field rule cannot be checked when one of the fields is
 * absent - so cross-field rules are attached after `.partial()` and written to
 * pass when a field is missing. The remaining case (PATCH sends only `endDate`
 * and the stored `startDate` is later) is a comparison against stored state,
 * which belongs in the service layer, not in request validation.
 */

const podShape = {
  code,
  name,
  description: optionalText,
  podLeadId: z.string().optional().nullable(),
};
export const podCreate = z.object(podShape);
export const podUpdate = z.object(podShape).partial();

const employeeShape = {
  empCode: code,
  name,
  email: z.string().trim().email("Enter a valid email address"),
  podId: z.string().min(1, "Pick a pod"),
  role: z.enum(["AGENT", "POD_LEAD", "MANAGER"]).default("AGENT"),
  status: entityStatus.default("ACTIVE"),
  joinDate: isoDate,
  maxDailyAssignments: z.coerce.number().int().min(1).max(8).default(3),
  maxConsecutiveWorkDays: z.coerce.number().int().min(1).max(31).default(6),
  weeklyOffQuota: z.coerce.number().int().min(0).max(3).default(1),
  preferredWeeklyOffs: dayList.default("0"),
  preferredShiftId: z.string().optional().nullable(),
  avoidWeekendWork: z.coerce.boolean().default(false),
  notes: optionalText,
};
export const employeeCreate = z.object(employeeShape);
export const employeeUpdate = z.object(employeeShape).partial();

const brandShape = {
  code,
  name,
  podId: z.string().min(1, "Pick a pod"),
  tier: z.enum(["ENTERPRISE", "GROWTH", "STARTER"]).default("GROWTH"),
  status: entityStatus.default("ACTIVE"),
  description: optionalText,
};
export const brandCreate = z.object(brandShape);
export const brandUpdate = z.object(brandShape).partial();

const processShape = {
  code,
  name,
  description: optionalText,
  requiresDedicatedAgent: z.coerce.boolean().default(false),
};
export const processCreate = z.object(processShape);
export const processUpdate = z.object(processShape).partial();

const shiftShape = {
  code,
  name,
  startMinute: z.coerce.number().int().min(0).max(1439),
  endMinute: z.coerce.number().int().min(0).max(1439),
  crossesMidnight: z.coerce.boolean().default(false),
};
/** A shift that ends before it starts must say so, or overlap checks go wrong. */
const shiftOrder = (v: { crossesMidnight?: boolean; startMinute?: number; endMinute?: number }) =>
  v.crossesMidnight ||
  v.startMinute == null ||
  v.endMinute == null ||
  v.endMinute > v.startMinute;
const shiftOrderMessage = {
  message: "A shift that ends before it starts must be marked as crossing midnight",
  path: ["crossesMidnight"],
};
export const shiftCreate = z.object(shiftShape).refine(shiftOrder, shiftOrderMessage);
export const shiftUpdate = z.object(shiftShape).partial().refine(shiftOrder, shiftOrderMessage);

const brandProcessShape = {
  brandId: z.string().min(1, "Pick a brand"),
  processId: z.string().min(1, "Pick a process"),
  shiftId: z.string().min(1, "Pick a shift"),
  calendarType: calendarType.default("ALL_DAYS_EXCEPT_PUBLIC_HOLIDAYS"),
  customOperatingDays: dayList.default("1,2,3,4,5"),
  minStaffPerDay: z.coerce.number().int().min(1).max(20).default(1),
  minStaffWeekend: z.coerce.number().int().min(0).max(20).optional().nullable(),
  requiresDedicatedAgent: z.coerce.boolean().optional().nullable(),
  active: z.coerce.boolean().default(true),
  notes: optionalText,
};
const customNeedsDays = (v: { calendarType?: string; customOperatingDays?: string }) =>
  v.calendarType !== "CUSTOM" ||
  v.customOperatingDays == null ||
  v.customOperatingDays.length > 0;
const customDaysMessage = {
  message: "A custom calendar needs at least one operating weekday",
  path: ["customOperatingDays"],
};
export const brandProcessCreate = z
  .object(brandProcessShape)
  .refine(customNeedsDays, customDaysMessage);
export const brandProcessUpdate = z
  .object(brandProcessShape)
  .partial()
  .refine(customNeedsDays, customDaysMessage);

const coverageOverrideShape = {
  brandProcessId: z.string().min(1),
  dayOfWeek: dayOfWeek.optional().nullable(),
  date: isoDate.optional().nullable(),
  minStaff: z.coerce.number().int().min(0).max(20),
  note: optionalText,
};
const oneTarget = (v: { dayOfWeek?: number | null; date?: string | null }) =>
  !(v.dayOfWeek != null && v.date != null);
const oneTargetMessage = {
  message: "Target a weekday or a specific date, not both",
  path: ["date"],
};
export const coverageOverrideCreate = z
  .object(coverageOverrideShape)
  .refine((v) => v.dayOfWeek != null || v.date != null, {
    message: "An override must target either a weekday or a specific date",
    path: ["date"],
  })
  .refine(oneTarget, oneTargetMessage);
export const coverageOverrideUpdate = z
  .object(coverageOverrideShape)
  .partial()
  .refine(oneTarget, oneTargetMessage);

const assignmentShape = {
  employeeId: z.string().min(1, "Pick an employee"),
  brandProcessId: z.string().min(1, "Pick a brand process"),
  isPrimary: z.coerce.boolean().default(true),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.optional().nullable(),
};
const effectiveOrder = (v: { effectiveFrom?: string; effectiveTo?: string | null }) =>
  !v.effectiveFrom || !v.effectiveTo || v.effectiveFrom <= v.effectiveTo;
const effectiveMessage = {
  message: "The end date cannot fall before the start date",
  path: ["effectiveTo"],
};
export const assignmentCreate = z
  .object(assignmentShape)
  .refine(effectiveOrder, effectiveMessage);
export const assignmentUpdate = z
  .object(assignmentShape)
  .partial()
  .refine(effectiveOrder, effectiveMessage);

const skillShape = {
  employeeId: z.string().min(1),
  processId: z.string().min(1),
  level: z.coerce.number().int().min(1).max(3).default(2),
};
export const skillCreate = z.object(skillShape);
export const skillUpdate = z.object(skillShape).partial();

const weeklyOffRuleShape = {
  employeeId: z.string().min(1),
  dayOfWeek,
  kind: z.enum(["FIXED", "PREFERRED"]).default("PREFERRED"),
};
export const weeklyOffRuleCreate = z.object(weeklyOffRuleShape);
export const weeklyOffRuleUpdate = z.object(weeklyOffRuleShape).partial();

const holidayShape = {
  date: isoDate,
  name,
  isOptional: z.coerce.boolean().default(false),
  region: z.string().trim().max(16).default("IN"),
};
export const holidayCreate = z.object(holidayShape);
export const holidayUpdate = z.object(holidayShape).partial();

const leaveShape = {
  employeeId: z.string().min(1, "Pick an employee"),
  startDate: isoDate,
  endDate: isoDate,
  type: leaveType.default("PLANNED"),
  status: leaveStatus.default("PENDING"),
  reason: optionalText,
};
export const leaveCreate = z.object(leaveShape).refine(orderedRange, rangeMessage);
export const leaveUpdate = z.object(leaveShape).partial().refine(orderedRange, rangeMessage);

const compOffShape = {
  employeeId: z.string().min(1),
  earnedOn: isoDate,
  expiresOn: isoDate,
  consumedOn: isoDate.optional().nullable(),
  status: z.enum(["AVAILABLE", "CONSUMED", "EXPIRED"]).default("AVAILABLE"),
  reason: optionalText,
};
const compOffOrder = (v: { earnedOn?: string; expiresOn?: string }) =>
  !v.earnedOn || !v.expiresOn || v.earnedOn <= v.expiresOn;
const compOffMessage = {
  message: "A comp-off cannot expire before it is earned",
  path: ["expiresOn"],
};
export const compOffCreate = z.object(compOffShape).refine(compOffOrder, compOffMessage);
export const compOffUpdate = z
  .object(compOffShape)
  .partial()
  .refine(compOffOrder, compOffMessage);

const availabilityShape = {
  employeeId: z.string().min(1),
  date: isoDate,
  status: z.enum(["UNAVAILABLE", "AVAILABLE_OVERRIDE"]),
  reason: optionalText,
};
export const availabilityCreate = z.object(availabilityShape);
export const availabilityUpdate = z.object(availabilityShape).partial();

export const configUpdate = z.object({
  weeklyOffQuotaDefault: z.coerce.number().int().min(0).max(3).optional(),
  maxConsecutiveWorkDaysDefault: z.coerce.number().int().min(1).max(31).optional(),
  maxDailyAssignmentsDefault: z.coerce.number().int().min(1).max(8).optional(),
  enforceWeeklyOffQuota: z.coerce.boolean().optional(),
  allowSkillPoolBackfill: z.coerce.boolean().optional(),
  grantIdleDaysAsOff: z.coerce.boolean().optional(),
  weightFairness: z.coerce.number().int().min(0).max(100).optional(),
  weightPreference: z.coerce.number().int().min(0).max(100).optional(),
  weightConsecutive: z.coerce.number().int().min(0).max(100).optional(),
  weightWeekend: z.coerce.number().int().min(0).max(100).optional(),
});

export const generateRequest = z.object({
  month,
  name: z.string().trim().max(120).optional(),
  strategy: z.enum(["balanced", "coverage-first", "people-first", "no-backfill"]).optional(),
  notes: optionalText,
});

/** One manual cell edit from the roster grid. */
export const rosterDayEdit = z.object({
  employeeId: z.string().min(1),
  date: isoDate,
  dayType,
  shiftId: z.string().optional().nullable(),
  brandProcessIds: z.array(z.string().min(1)).max(8).default([]),
  note: optionalText,
});

export const scenarioChange = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("EMPLOYEE_UNAVAILABLE"),
    employeeId: z.string().min(1),
    dates: z.array(isoDate).min(1, "Pick at least one date"),
    reason: z.string().trim().max(240).optional(),
  }),
  z.object({
    kind: z.literal("LEAVE_REQUEST"),
    employeeId: z.string().min(1),
    startDate: isoDate,
    endDate: isoDate,
    leaveType: leaveType.default("PLANNED"),
  }),
  z.object({
    kind: z.literal("COVERAGE_REQUIREMENT"),
    brandProcessId: z.string().min(1),
    minStaffPerDay: z.coerce.number().int().min(0).max(20),
  }),
  z.object({
    kind: z.literal("CALENDAR_CHANGE"),
    brandProcessId: z.string().min(1),
    calendarType,
    customOperatingDays: dayList.optional(),
  }),
  z.object({
    kind: z.literal("ADD_ASSIGNMENT"),
    employeeId: z.string().min(1),
    brandProcessId: z.string().min(1),
  }),
  z.object({
    kind: z.literal("REMOVE_ASSIGNMENT"),
    employeeId: z.string().min(1),
    brandProcessId: z.string().min(1),
  }),
]);

export const simulateRequest = z.object({
  month,
  baseRosterId: z.string().optional(),
  name: z.string().trim().max(120).optional(),
  changes: z.array(scenarioChange).min(1, "Add at least one change to simulate"),
  save: z.coerce.boolean().default(false),
});

export const compareRequest = z.object({
  month,
  strategies: z
    .array(z.enum(["balanced", "coverage-first", "people-first", "no-backfill"]))
    .min(2, "Compare at least two strategies")
    .optional(),
});

export const publishRequest = z.object({
  notes: optionalText,
});
