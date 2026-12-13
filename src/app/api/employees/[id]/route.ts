import { resources } from "@/server/resources";

export const GET = resources["employees"].get;
export const PATCH = resources["employees"].update;
export const DELETE = resources["employees"].remove;
