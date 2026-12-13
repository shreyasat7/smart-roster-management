import { resources } from "@/server/resources";

export const GET = resources["coverage-overrides"].get;
export const PATCH = resources["coverage-overrides"].update;
export const DELETE = resources["coverage-overrides"].remove;
