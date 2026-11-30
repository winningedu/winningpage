import type { z } from "zod";
import type { meResponse } from "../../../shared/enrollment/me.js";

export interface MyEnrollmentState {
  /** 올해 학적과 열린 변경 신청. 읽기 전이나 실패면 null. */
  data: z.output<typeof meResponse> | null;
  reload: () => Promise<void>;
}
