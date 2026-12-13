import { resources } from "@/server/resources";

export const GET = resources["pods"].get;
export const PATCH = resources["pods"].update;
export const DELETE = resources["pods"].remove;
