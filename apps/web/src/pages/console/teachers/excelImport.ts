// W15 판정 이름과 적용(청크 전송). 서버 판정 9종의 화면 이름, 오류 여부와 20행씩 나눠 보내는 적용 순서를 둔다.

import {
  type ImportMode,
  type ImportRequest,
  importResponseSchema,
} from "@winning/shared/console/teachers/import.js";
import type {
  ImportReason,
  ImportVerdict,
} from "@winning/shared/console/teachers/import-preview.js";
import { api } from "@/lib/http/client";
import { failureMessage } from "@/pages/console/teachers/roster";
import type { IssuedRow, TeacherFileRow } from "@/pages/console/teachers/types";

export type {
  ImportMode as ApplyMode,
  ImportReason as Reason,
  ImportVerdict as Verdict,
};

export interface ApplyTotals {
  created: number;
  updated: number;
  accounts: number;
  /** 계정 안내 알림톡 결과(W15 발송 결과, 사 #126). */
  sent: number;
  failed: number;
  files: IssuedRow[];
  /** 끝낸 청크 수. 다시 적용하면 그 뒤부터 보낸다. */
  chunksDone: number;
}

export const VERDICT_LABEL: Record<ImportVerdict, string> = {
  format_error: "형식 오류",
  group_not_registered: "등록되지 않은 그룹",
  class_duplicate: "파일 안 반 중복",
  phone_conflict: "전화번호 오류",
  same_name_other: "이름이 같은 다른 선생님",
  shared_login: "여러 반 공통 아이디",
  same: "동일",
  changed: "변경",
  new: "신규",
};

const ERRORS: ImportVerdict[] = [
  "format_error",
  "group_not_registered",
  "class_duplicate",
  "phone_conflict",
];

export const REASON_LABEL: Record<ImportReason, string> = {
  name: "이름을 적어요",
  phone: "전화번호를 확인해 주세요",
  grade: "학년은 중1~고3 중에서 골라 적어요",
  class: "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
  group_without_class: "그룹을 적었다면 학년과 반도 적어요",
  mixed_class_conflict:
    "같은 그룹과 반 이름으로 학년이 정해진 반이 있어 다학년으로 만들 수 없어요. 반 이름을 바꾸거나 그 반을 먼저 삭제해 주세요",
};

const ACADEMY_GRADE_LABEL =
  "학년은 중1~고3 중 하나 또는 다학년으로 적어요. 비워 두면 다학년으로 등록돼요";

/** 학원만 학년 오류 문구가 다학년을 알려 준다. */
export const reasonLabel = (reason: ImportReason, academy: boolean) =>
  academy && reason === "grade" ? ACADEMY_GRADE_LABEL : REASON_LABEL[reason];

export const isErrorVerdict = (v: ImportVerdict) => ERRORS.includes(v);

/** 서버가 청크 하나에 받는 행 수(MAX_IMPORT_ROWS)와 같다. */
const CHUNK = 20;
const FAILED_MESSAGE =
  "일부만 적용됐어요. 같은 화면에서 다시 적용하면 이어서 처리해요";

export const EMPTY_TOTALS: ApplyTotals = {
  created: 0,
  updated: 0,
  accounts: 0,
  sent: 0,
  failed: 0,
  files: [],
  chunksDone: 0,
};

const sendChunk = (json: ImportRequest) =>
  api.post("console/teachers/import", { json }).json(importResponseSchema);

const last4 = (phone: string) => phone.replace(/\D/g, "").slice(-4);

/**
 * 오류가 아닌 행만 20행씩 순서대로 보낸다. 같은 requestId 와 순번은 서버가 한 번만 처리하므로
 * 실패하면 totals 를 들고 다시 부르면 끝낸 청크는 건너뛰고 이어서 보낸다(임시 비밀번호는 응답에만 있어 totals 에 모은다).
 */
export async function applyRows(
  rows: TeacherFileRow[],
  mode: ImportMode,
  requestId: string,
  from: ApplyTotals,
): Promise<{ totals: ApplyTotals; error: string | null }> {
  const totals: ApplyTotals = { ...from, files: [...from.files] };
  for (let i = totals.chunksDone * CHUNK; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    let body: Awaited<ReturnType<typeof sendChunk>>;
    try {
      body = await sendChunk({
        requestId,
        chunkIndex: totals.chunksDone + 1,
        mode,
        rows: chunk,
      });
    } catch (error) {
      return { totals, error: failureMessage(error, FAILED_MESSAGE) };
    }
    totals.created += body.counts.created;
    totals.updated += body.counts.updated;
    totals.accounts += body.counts.accounts;
    for (const account of body.accounts) {
      if (account.sendStatus === "sent") totals.sent += 1;
      if (account.sendStatus === "failed") totals.failed += 1;
      const people = account.rowIndexes.map((n) => chunk[n] as TeacherFileRow);
      const first = people[0] as TeacherFileRow;
      totals.files.push({
        name: first.name,
        phoneLast4: last4(first.phone),
        grade: people
          .map((p) => p.grade)
          .filter(Boolean)
          .join(", "),
        className: people
          .map((p) => p.className)
          .filter(Boolean)
          .join(", "),
        loginId: account.loginId,
        tempPassword: account.tempPassword,
      });
    }
    totals.chunksDone += 1;
  }
  return { totals, error: null };
}
