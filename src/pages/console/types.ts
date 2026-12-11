// 콘솔 화면 여러 곳이 함께 쓰는 타입.

import type { REASONS } from "@/pages/console/proxy-select/ProxyReasonField";

export type ChipTone =
  | "Info"
  | "Neutral"
  | "Danger"
  | "Warning"
  | "Success"
  | "Badge"
  | "Primary"
  | "Disabled"
  | "Outline"
  | "Caution";

export interface FormatErrorItem {
  /** 줄 번호. 0 이면 줄 없이 이유만 보인다. */
  row: number;
  name: string;
  cell: string;
  value: string;
  message: string;
}

export type GradeLabeler = (grade: string | null) => string;

export type Reason = (typeof REASONS)[number]["value"];
