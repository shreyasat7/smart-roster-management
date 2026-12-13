import { resources } from "@/server/resources";

export const GET = resources["holidays"].get;
export const PATCH = resources["holidays"].update;
export const DELETE = resources["holidays"].remove;
