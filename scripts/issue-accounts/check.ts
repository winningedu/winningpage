import type { SupabaseClient } from "@supabase/supabase-js";
import { gate, LAST_LINE } from "./gate.js";
import { loadPlan } from "./plan.js";
import { printReport } from "./report.js";
import type { Print, RunInput } from "./types.js";

export async function check(
  admin: SupabaseClient,
  input: RunInput,
  print: Print,
): Promise<number> {
  const plan = await loadPlan(admin, input);
  printReport(plan, print);
  const { stopped } = await gate(admin, plan, input.confirm, print);
  print(stopped ? LAST_LINE.stopped : LAST_LINE.ready);
  return stopped ? 1 : 0;
}
