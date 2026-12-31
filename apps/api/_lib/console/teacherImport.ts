// 교사 엑셀 일괄 등록(W15) 도우미. 행 판정은 서버가 다시 계산하고, 등록은 T13 의 등록 경로를 그대로 쓴다.
// 임시 비밀번호는 응답에 한 번만 싣고 저장하거나 로그에 남기지 않는다. 실행 기록에는 행 번호와 판정 코드만 둔다.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startEarly } from "@winning/core/concurrency/startEarly.js";
import { normalizeClassName } from "@winning/core/console/className.js";
import type { Tables } from "@winning/core/db/database.types.js";
import { SCHOOL_GRADES } from "@winning/shared/common/grades.js";
import { MOBILE_PATTERN } from "@winning/shared/common/phone.js";
import type {
  importRequestSchema,
  importResponseSchema,
} from "@winning/shared/console/teachers/import.js";
import type {
  importReasonSchema,
  importRowSchema,
  importVerdictSchema,
} from "@winning/shared/console/teachers/import-preview.js";
import type { z } from "zod";
import { writeConsoleAuditLog } from "#api/_lib/console/audit.js";
import {
  type RegisterInput,
  RpcError,
  registerTeacherWithAccount,
  TEACHERS_RESOURCE_KEY,
} from "#api/_lib/console/teacherAccounts.js";
import type { ConsoleAuditCtx } from "#api/_lib/console/types.js";

type ImportRowInput = z.output<typeof importRowSchema>;
type ImportRequest = z.output<typeof importRequestSchema>;
type ImportVerdict = z.output<typeof importVerdictSchema>;
type ImportReason = z.output<typeof importReasonSchema>;
type ImportOutcome = z.output<typeof importResponseSchema>;
type ImportRowResult = ImportOutcome["rows"][number];
type ImportAccount = ImportOutcome["accounts"][number];

type ExistingTeacher = Pick<
  Tables<"teachers">,
  "id" | "name" | "phone" | "deleted_at"
>;
type ImportClass = Pick<
  Tables<"classes">,
  "id" | "grade" | "group_id" | "name"
>;
type StoredRun = Pick<
  Tables<"teacher_import_runs">,
  | "id"
  | "tenant_id"
  | "finished_at"
  | "total_rows"
  | "created_count"
  | "updated_count"
  | "account_count"
  | "error_count"
> & { row_results: ImportRowResult[] };

interface JudgeContext {
  orgType: string;
  groups: Map<string, string>;
  teachersByPhone: Map<string, ExistingTeacher>;
  /** 이름이 같은 기존 교사들의 전화번호. */
  phonesByName: Map<string, Set<string>>;
  classIdByKey: Map<string, string>;
  /** 학년 없는 다학년 학급(학원): `${그룹id 또는 빈 문자열}|${반 이름 소문자}` 에서 학급 id. */
  mixedClassIdByKey: Map<string, string>;
  /** 이번 학년도 학년 학급의 `${그룹id 또는 빈 문자열}|${반 이름 소문자}`. */
  gradedClassKeys: Set<string>;
  holderByClassId: Map<string, ExistingTeacher>;
}

interface PreparedLine {
  index: number;
  name: string;
  phone: string;
  /** 다학년 학급 행이면 null. */
  grade: string | null;
  className: string;
  groupId: string | null;
  classKey: string | null;
  classId: string | null;
  /** 반이 있는 행의 `${그룹id 또는 빈 문자열}|${반 이름 소문자}`(학년과 무관). */
  nameKey: string | null;
}

type ImportResult =
  | { status: "ok"; outcome: ImportOutcome }
  | { status: "request_id_in_use" }
  | { status: "key_mismatch" }
  | { status: "in_progress" };

const GRADES: readonly string[] = SCHOOL_GRADES;

const ERROR_VERDICTS: ImportVerdict[] = [
  "format_error",
  "group_not_registered",
  "class_duplicate",
  "phone_conflict",
];

function classKeyOf(grade: string, groupId: string | null, name: string) {
  return `${grade}|${groupId ?? ""}|${name.toLowerCase()}`;
}

const mixedKeyOf = (groupId: string | null, name: string) =>
  `${groupId ?? ""}|${name.toLowerCase()}`;

const isMixedToken = (cell: string) => cell.replace(/\s/g, "") === "다학년";

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, "");
}

async function loadJudgeContext(
  admin: SupabaseClient,
  tenantId: string,
  phones: string[],
  names: string[],
  grades: string[],
  hasClassName: boolean,
): Promise<JudgeContext> {
  // 서로 기대지 않는 읽기 넷을 함께 시작하고, 확인은 원래 순서대로 해서 먼저 실패한 읽기의 오류가 나오게 한다.
  const tenantRead = startEarly(
    admin
      .from("tenants")
      .select("org_type, school_year")
      .eq("id", tenantId)
      .maybeSingle(),
  );
  const groupRead = startEarly(
    admin
      .from("class_groups")
      .select("id, name, deleted_at")
      .eq("tenant_id", tenantId),
  );
  const teacherRead = startEarly(
    admin
      .from("teachers")
      .select("id, name, phone, deleted_at")
      .eq("tenant_id", tenantId)
      .in("phone", phones),
  );
  const nameRead = startEarly(
    admin
      .from("teachers")
      .select("id, name, phone, deleted_at")
      .eq("tenant_id", tenantId)
      .in("name", names),
  );

  const { data: tenant, error: tenantError } = await tenantRead;
  if (tenantError || !tenant)
    throw new RpcError("tenant read", tenantError?.code);

  const { data: groups, error: groupError } = await groupRead;
  if (groupError) throw new RpcError("class_groups read", groupError.code);

  const { data: teachers, error: teacherError } = await teacherRead;
  if (teacherError) throw new RpcError("teachers read", teacherError.code);

  const { data: sameNames, error: nameError } = await nameRead;
  if (nameError) throw new RpcError("teachers read", nameError.code);

  const classIdByKey = new Map<string, string>();
  const mixedClassIdByKey = new Map<string, string>();
  const gradedClassKeys = new Set<string>();
  const holderByClassId = new Map<string, ExistingTeacher>();
  // 다학년 행은 학년 칸이 비어도 학급을 가리키므로 반 이름이 있으면 학급을 읽는다.
  if (hasClassName) {
    const { data: classes, error: classError } = await admin
      .from("classes")
      .select("id, grade, group_id, name")
      .eq("tenant_id", tenantId)
      .eq("school_year", tenant.school_year);
    if (classError) throw new RpcError("classes read", classError.code);
    const classRows: ImportClass[] = classes ?? [];
    for (const c of classRows) {
      if (c.grade === null) {
        mixedClassIdByKey.set(mixedKeyOf(c.group_id, c.name), c.id);
      } else {
        gradedClassKeys.add(mixedKeyOf(c.group_id, c.name));
        if (grades.includes(c.grade))
          classIdByKey.set(classKeyOf(c.grade, c.group_id, c.name), c.id);
      }
    }

    const classIds = [...classIdByKey.values(), ...mixedClassIdByKey.values()];
    if (classIds.length > 0) {
      const { data: assignments, error: assignError } = await admin
        .from("teacher_class_assignments")
        .select("teacher_id, class_id")
        .in("class_id", classIds);
      if (assignError) throw new RpcError("assignments read", assignError.code);
      const assignmentRows: Pick<
        Tables<"teacher_class_assignments">,
        "teacher_id" | "class_id"
      >[] = assignments ?? [];
      const teacherByClass = new Map(
        assignmentRows.map((a) => [a.class_id, a.teacher_id]),
      );
      const { data: holders, error: holderError } = await admin
        .from("teachers")
        .select("id, name, phone, deleted_at")
        .in("id", [...new Set(teacherByClass.values())]);
      if (holderError) throw new RpcError("teachers read", holderError.code);
      const holderRows: ExistingTeacher[] = holders ?? [];
      const holderById = new Map(holderRows.map((t) => [t.id, t]));
      for (const [classId, teacherId] of teacherByClass) {
        const holder = holderById.get(teacherId);
        if (holder) holderByClassId.set(classId, holder);
      }
    }
  }

  const sameNameRows: ExistingTeacher[] = sameNames ?? [];
  const groupRows: Pick<
    Tables<"class_groups">,
    "id" | "name" | "deleted_at"
  >[] = groups ?? [];
  const phoneRows: ExistingTeacher[] = teachers ?? [];
  const phonesByName = new Map<string, Set<string>>();
  for (const t of sameNameRows.filter((t) => !t.deleted_at)) {
    phonesByName.set(
      t.name,
      (phonesByName.get(t.name) ?? new Set()).add(t.phone),
    );
  }

  return {
    orgType: tenant.org_type,
    groups: new Map(
      groupRows
        .filter((g) => !g.deleted_at)
        .map((g) => [g.name.toLowerCase(), g.id]),
    ),
    teachersByPhone: new Map(
      phoneRows.filter((t) => !t.deleted_at).map((t) => [t.phone, t]),
    ),
    phonesByName,
    classIdByKey,
    mixedClassIdByKey,
    gradedClassKeys,
    holderByClassId,
  };
}

/**
 * 다학년 행이 있는 그룹과 반 이름이 학년 학급(이번 학년도 또는 파일 안)과 겹치면 다학년 학급을 만들 수 없어(WC105) 그 행 모두를
 * 형식 오류로 바꾼다. 이미 다학년 학급이 있으면 행이 그 학급으로 가므로 겹침이 아니다.
 */
function flagMixedConflicts(
  prepared: PreparedLine[],
  context: JudgeContext,
  verdicts: ImportVerdict[],
  reasons: ImportReason[][],
) {
  const lines = prepared.filter(
    (row) =>
      verdicts[row.index] === "new" &&
      row.nameKey !== null &&
      !context.mixedClassIdByKey.has(row.nameKey),
  );
  const mixedKeys = new Set<string | null>();
  const gradedKeys = new Set<string | null>(context.gradedClassKeys);
  for (const row of lines) {
    (row.grade === null ? mixedKeys : gradedKeys).add(row.nameKey);
  }
  for (const row of lines) {
    if (!mixedKeys.has(row.nameKey) || !gradedKeys.has(row.nameKey)) continue;
    verdicts[row.index] = "format_error";
    reasons[row.index] = ["mixed_class_conflict"];
  }
}

/** 형식, 그룹, 전화번호, 다학년 학급 겹침, 학급 중복 순으로 본다. 학급 중복은 앞선 오류 행을 뺀 행끼리 비교한다. */
function judgeRows(
  rows: ImportRowInput[],
  context: JudgeContext,
): {
  prepared: PreparedLine[];
  verdicts: ImportVerdict[];
  reasons: ImportReason[][];
} {
  const verdicts: ImportVerdict[] = [];
  const reasons: ImportReason[][] = [];
  const prepared: PreparedLine[] = [];
  const firstNameByPhone = new Map<string, string>();

  for (const [index, input] of rows.entries()) {
    const name = input.name.trim();
    const phone = normalizePhone(input.phone);
    const grade = input.grade.trim();
    const className = input.className.trim();
    const group = input.group.trim();
    const hasClass = grade !== "" || className !== "";
    const normalizedClass = normalizeClassName(className);
    // 결정 118: 학년은 중1~고3 여섯 값, 반은 비거나 0 뿐인 값만 막는다. 선생님 엑셀도 학교가 아닌 기관은 다학년과 빈 학년 칸을
    // 받는다(2026-12-31).
    const mixed =
      context.orgType !== "학교" &&
      hasClass &&
      (grade === "" || isMixedToken(grade));
    const row: PreparedLine = {
      index,
      name,
      phone,
      grade: mixed ? null : grade,
      className,
      groupId: null,
      classKey: null,
      classId: null,
      nameKey: null,
    };
    prepared.push(row);

    const rowReasons: ImportReason[] = [];
    if (name === "") rowReasons.push("name");
    if (!MOBILE_PATTERN.test(phone)) rowReasons.push("phone");
    if (hasClass && !mixed && !GRADES.includes(grade)) rowReasons.push("grade");
    if (hasClass && normalizedClass === "") rowReasons.push("class");
    if (!hasClass && group !== "") rowReasons.push("group_without_class");
    if (rowReasons.length > 0) {
      verdicts.push("format_error");
      reasons[index] = rowReasons;
      continue;
    }

    if (group !== "") {
      const groupId =
        context.orgType === "학교"
          ? undefined
          : context.groups.get(group.toLowerCase());
      if (!groupId) {
        verdicts.push("group_not_registered");
        continue;
      }
      row.groupId = groupId;
    }

    const existing = context.teachersByPhone.get(phone);
    const earlierName = firstNameByPhone.get(phone);
    if (
      (existing && existing.name !== name) ||
      (earlierName !== undefined && earlierName !== name)
    ) {
      verdicts.push("phone_conflict");
      continue;
    }
    if (earlierName === undefined) firstNameByPhone.set(phone, name);

    if (hasClass) {
      // 적용(fn_class_ensure)이 같은 그룹과 이름의 다학년 학급을 학년 학급보다 먼저 쓰므로 미리보기도 그렇게 맞춘다.
      const mixedKey = mixedKeyOf(row.groupId, normalizedClass);
      const mixedId = context.mixedClassIdByKey.get(mixedKey);
      row.nameKey = mixedKey;
      row.classKey =
        row.grade === null || mixedId
          ? `mixed|${mixedKey}`
          : classKeyOf(grade, row.groupId, normalizedClass);
      row.classId = mixedId ?? context.classIdByKey.get(row.classKey) ?? null;
    }
    verdicts.push("new");
  }

  flagMixedConflicts(prepared, context, verdicts, reasons);

  const seen = new Set<string>();
  for (const row of prepared) {
    if (verdicts[row.index] !== "new" || !row.classKey) continue;
    if (seen.has(row.classKey)) verdicts[row.index] = "class_duplicate";
    else seen.add(row.classKey);
  }

  const personCount = new Map<string, number>();
  const phonesByName = new Map<string, Set<string>>();
  for (const [name, phones] of context.phonesByName) {
    phonesByName.set(name, new Set(phones));
  }
  for (const row of prepared) {
    if (verdicts[row.index] !== "new") continue;
    const key = `${row.name}|${row.phone}`;
    personCount.set(key, (personCount.get(key) ?? 0) + 1);
    phonesByName.set(
      row.name,
      (phonesByName.get(row.name) ?? new Set()).add(row.phone),
    );
  }

  for (const row of prepared) {
    if (verdicts[row.index] !== "new") continue;
    const holder = row.classId
      ? context.holderByClassId.get(row.classId)
      : null;
    if (holder) {
      verdicts[row.index] =
        holder.name === row.name && holder.phone === row.phone
          ? "same"
          : "changed";
    } else if (!row.classKey && context.teachersByPhone.has(row.phone)) {
      verdicts[row.index] = "same";
    } else if ((phonesByName.get(row.name)?.size ?? 0) > 1) {
      verdicts[row.index] = "same_name_other";
    } else if ((personCount.get(`${row.name}|${row.phone}`) ?? 0) > 1) {
      verdicts[row.index] = "shared_login";
    }
  }
  return { prepared, verdicts, reasons };
}

/** 기관의 현재 교사와 학급을 읽어 모든 행을 판정한다. 읽기만 한다. */
async function judgeAll(
  admin: SupabaseClient,
  tenantId: string,
  rows: ImportRowInput[],
): Promise<{
  prepared: PreparedLine[];
  verdicts: ImportVerdict[];
  reasons: ImportReason[][];
}> {
  const rowGrades = rows
    .map((r) => r.grade.trim())
    .filter((g) => GRADES.includes(g));
  const context = await loadJudgeContext(
    admin,
    tenantId,
    rows.map((r) => normalizePhone(r.phone)),
    rows.map((r) => r.name.trim()).filter((n) => n !== ""),
    [...new Set(rowGrades)],
    rows.some((r) => r.className.trim() !== ""),
  );
  return judgeRows(rows, context);
}

/** 미리보기(W15): 쓰지 않고 행 판정만 돌려준다. 적용 때 서버가 같은 규칙으로 다시 계산한다. */
export async function previewTeacherImport(
  admin: SupabaseClient,
  tenantId: string,
  rows: ImportRowInput[],
): Promise<
  { index: number; verdict: ImportVerdict; reasons?: ImportReason[] }[]
> {
  const { verdicts, reasons } = await judgeAll(admin, tenantId, rows);
  return verdicts.map((verdict, index) =>
    verdict === "format_error"
      ? { index, verdict, reasons: reasons[index] ?? [] }
      : { index, verdict },
  );
}

/** 같은 기관의 끝난 실행이 있으면 저장된 결과. 임시 비밀번호는 저장하지 않으므로 accounts 는 비어 있다. */
function replayOf(run: StoredRun): ImportOutcome {
  return {
    runId: run.id,
    replayed: true,
    counts: {
      total: run.total_rows,
      created: run.created_count,
      updated: run.updated_count,
      accounts: run.account_count,
      errors: run.error_count,
      skipped: run.row_results.filter(
        (r) => r.verdict === "changed" && !r.applied,
      ).length,
    },
    rows: run.row_results,
    accounts: [],
  };
}

/** 청크 본문(적용 방식과 행)의 해시. parseImportBody 가 키 순서를 고정하므로 같은 내용이면 같다. */
function payloadHashOf(request: ImportRequest): string {
  return createHash("sha256")
    .update(JSON.stringify({ mode: request.mode, rows: request.rows }))
    .digest("hex");
}

/**
 * (requestId, chunkIndex) 키를 fn_teacher_import_chunk_claim 으로 잡는다. 끝난 청크는 저장된 결과를 돌려주고,
 * 해시가 다르면 key_mismatch, 60초 안에 처리 중이면 in_progress, 다른 기관의 requestId 면 request_id_in_use 다.
 * 60초가 지난 미완료 청크는 행 잠금 아래 한 요청만 이어받는다(행마다 다시 판정하므로 이미 반영된 행은 동일이 된다).
 * 순서: 키 선점 -> 행 판정 -> 등록(T13 경로) -> 감사 로그 -> 실행 기록 완료.
 */
export async function runTeacherImport(
  ctx: ConsoleAuditCtx,
  request: ImportRequest,
): Promise<ImportResult> {
  const admin = ctx.supabaseAdmin;
  const tenantId = ctx.console.tenantId;
  const { data: claimed, error: claimError } = await admin.rpc(
    "fn_teacher_import_chunk_claim",
    {
      p_tenant: tenantId,
      p_request_id: request.requestId,
      p_chunk_index: request.chunkIndex,
      p_payload_hash: payloadHashOf(request),
      p_actor: ctx.userId ?? null,
      p_proxy_session: ctx.console.proxySessionId,
      p_total_rows: request.rows.length,
    },
  );
  const claim: { outcome: string; run_id: string } | undefined = claimed?.[0];
  if (claimError || !claim)
    throw new RpcError("fn_teacher_import_chunk_claim", claimError?.code);
  const runId = claim.run_id;
  if (claim.outcome === "other_tenant") return { status: "request_id_in_use" };
  if (claim.outcome === "mismatch") return { status: "key_mismatch" };
  if (claim.outcome === "in_progress") return { status: "in_progress" };
  if (claim.outcome === "replay") {
    const { data, error } = await admin
      .from("teacher_import_runs")
      .select(
        "id, tenant_id, finished_at, total_rows, created_count, updated_count, account_count, error_count, row_results",
      )
      .eq("id", runId)
      .maybeSingle();
    if (error || !data)
      throw new RpcError("teacher_import_runs read", error?.code);
    const run: StoredRun = data;
    return { status: "ok", outcome: replayOf(run) };
  }

  const { prepared, verdicts } = await judgeAll(admin, tenantId, request.rows);

  const rows: ImportRowResult[] = verdicts.map((verdict, index) => ({
    index,
    verdict,
    applied:
      verdict === "new" ||
      verdict === "same_name_other" ||
      verdict === "shared_login" ||
      (verdict === "changed" && request.mode === "overwrite"),
  }));

  // 같은 사람(이름과 전화번호)의 행은 한 번의 등록으로 묶어 아이디 하나를 공통으로 쓴다.
  const persons = new Map<string, PreparedLine[]>();
  for (const row of prepared) {
    if (!rows[row.index]?.applied) continue;
    const key = `${row.name}|${row.phone}`;
    persons.set(key, [...(persons.get(key) ?? []), row]);
  }

  const accounts: ImportAccount[] = [];
  let created = 0;
  for (const personRows of persons.values()) {
    const [first] = personRows;
    if (!first) continue;
    const classes: RegisterInput["classes"] = personRows
      .filter((r) => r.classKey && verdicts[r.index] !== "changed")
      .map((r) => ({
        grade: r.grade,
        name: r.className,
        ...(r.groupId ? { group_id: r.groupId } : {}),
      }));
    const result = await registerTeacherWithAccount(ctx, {
      tenantId,
      name: first.name,
      phone: first.phone,
      role: "homeroom",
      classes,
    });
    if (result.verdict === "created") created++;
    if (result.issued && result.send) {
      accounts.push({
        loginId: result.loginId,
        tempPassword: result.issued.tempPassword,
        rowIndexes: personRows.map((r) => r.index),
        sendStatus: result.send.status,
      });
    }
    for (const r of personRows) {
      if (verdicts[r.index] !== "changed" || !r.classId) continue;
      const { error } = await admin.rpc("fn_teacher_import_move_class", {
        p_class_id: r.classId,
        p_teacher_id: result.teacherId,
      });
      if (error) throw new RpcError("fn_teacher_import_move_class", error.code);
    }
  }

  const changed = rows.filter((r) => r.verdict === "changed");
  const counts = {
    total: rows.length,
    created,
    updated: changed.filter((r) => r.applied).length,
    accounts: accounts.length,
    errors: rows.filter((r) => ERROR_VERDICTS.includes(r.verdict)).length,
    skipped: changed.filter((r) => !r.applied).length,
  };

  await writeConsoleAuditLog(ctx, {
    action: "teacher_import",
    resourceKey: TEACHERS_RESOURCE_KEY,
    targetId: runId,
    rowCount: counts.total,
    meta: {
      created: counts.created,
      updated: counts.updated,
      accounts: counts.accounts,
      errors: counts.errors,
      skipped: counts.skipped,
    },
  });
  const { error: finishError } = await admin
    .from("teacher_import_runs")
    .update({
      created_count: counts.created,
      updated_count: counts.updated,
      account_count: counts.accounts,
      error_count: counts.errors,
      row_results: rows,
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
  if (finishError)
    throw new RpcError("teacher_import_runs update", finishError.code);

  return {
    status: "ok",
    outcome: { runId, replayed: false, counts, rows, accounts },
  };
}
