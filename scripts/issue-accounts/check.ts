import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPlan } from "./plan.js";
import { printReport } from "./report.js";
import type { Print, RunInput } from "./types.js";

export async function check(
  admin: SupabaseClient,
  input: RunInput,
  print: Print,
): Promise<void> {
  printReport(await loadPlan(admin, input), print);
}
