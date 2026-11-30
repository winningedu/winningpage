export type {
  SpecialReason,
  StudentRow,
} from "../../../../shared/console/students.js";

export interface SpecialThresholds {
  execRatePct: number;
  inactiveDays: number;
  feedbackWaitDays: number;
}
