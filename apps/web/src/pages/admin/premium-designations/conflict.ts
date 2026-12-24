import { PREMIUM_DESIGNATION_CODE } from "@winning/shared/premium/designation.js";
import { ApiError } from "@/lib/http/client";

export const isVersionConflict = (error: unknown) =>
  error instanceof ApiError &&
  error.code === PREMIUM_DESIGNATION_CODE.VERSION_CONFLICT;
