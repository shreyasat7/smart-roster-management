import { resources } from "@/server/resources";

export const GET = resources["weekly-off-rules"].get;
export const PATCH = resources["weekly-off-rules"].update;
export const DELETE = resources["weekly-off-rules"].remove;
