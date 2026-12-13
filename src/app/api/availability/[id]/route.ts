import { resources } from "@/server/resources";

export const GET = resources["availability"].get;
export const PATCH = resources["availability"].update;
export const DELETE = resources["availability"].remove;
