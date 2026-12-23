import type { SERVICES } from "@/pages/console/students/services";

export type {
  SpecialReason,
  StudentRow,
} from "@winning/shared/console/students.js";

export interface SpecialThresholds {
  execRatePct: number;
  inactiveDays: number;
  feedbackWaitDays: number;
}

export type ServiceKey = (typeof SERVICES)[number]["key"];
