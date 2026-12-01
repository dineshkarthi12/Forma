import type { ZodType, ZodTypeDef } from "zod";
import { ApiError } from "./errors";

/** Parses untrusted input; failures become 400 VALIDATION_FAILED with field details. */
export function parse<T>(schema: ZodType<T, ZodTypeDef, unknown>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success)
    throw new ApiError(
      "VALIDATION_FAILED",
      r.error.issues[0]?.message ?? "Invalid input",
      r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  return r.data;
}
