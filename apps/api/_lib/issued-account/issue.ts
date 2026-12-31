// 한 사람 발급: Auth 계정을 만들고 fn_issue_account 로 회원 정보와 발급 행을 넣는다.
// 임시 비밀번호는 Auth 에 넣지 않고 호출자에게 한 번 돌려준다. 로그에는 프로필 id 만 남긴다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { syntheticEmail } from "#api/_lib/console/teacherAccounts.js";
import {
  ISSUED_ID_PATTERN,
  newCredential,
  newTempSecret,
} from "#api/_lib/issued-account/credentials.js";
import { mobileDigits, ownNumber } from "#api/_lib/issued-account/phones.js";
import type { Actor } from "#api/_lib/issued-account/types.js";

export type IssueFailure =
  | "INVALID_INPUT"
  | "AUTH_FAILED"
  | "ID_TAKEN"
  | "ALREADY_MEMBER"
  | "PHONE_TAKEN"
  | "DB_REFUSED"
  | "DB_FAILED";

interface Issued {
  key: string;
  profileId: string;
  /** 실제로 쓴 아이디다. 겹치면 넘겨받은 것과 다르다. */
  loginId: string;
  tempPassword: string;
  tempExpiresAt: string;
}

/** unknown 은 DB 에 들어갔는지 확인하지 못한 것이다. 계정은 남겨 둔다. */
export type IssueOutcome =
  | (Issued & { status: "issued" | "unknown" })
  | { status: "failed"; key: string; code: IssueFailure };

export const issueSchema = z.object({
  key: z.string().min(1),
  yearDigits: z.string().regex(/^\d{2}$/),
  role: z.enum(["student", "parent"]),
  name: z.string().trim().min(1),
  phone: z.string().nullable(),
  /** 학생의 학부모 번호. 본인 번호가 없을 때만 저장한다. */
  guardianPhone: z.string().nullable(),
  schoolName: z.string().nullable(),
  birthDate: z.iso.date().nullable(),
  timeZone: z.string().min(1),
  /** 발급 파일에 먼저 적어 둔 아이디와 임시 비밀번호. 없으면 만든다. */
  credential: z
    .object({
      loginId: z
        .string()
        .refine((id) => ISSUED_ID_PATTERN.test(id.toLowerCase())),
      tempPassword: z.string().min(1),
    })
    .optional(),
});

const ID_ATTEMPTS = 5;
// fn_issue_account 와 그 제약이 던지는 코드. 받았으면 트랜잭션은 되돌려졌다.
const REFUSALS = new Set(["WC199", "23505", "23514", "22023"]);

function refusal(error: { code: string; message?: string }): IssueFailure {
  if (error.code === "WC199") return "ALREADY_MEMBER";
  return error.message === "profiles_tenant_phone_unique_idx"
    ? "PHONE_TAKEN"
    : "DB_REFUSED";
}

/** 저장할 번호. 형식이 틀렸거나 필요한 번호가 없으면 null. */
function storedPhones(input: z.output<typeof issueSchema>) {
  const phone = mobileDigits(input.phone);
  const guardian = mobileDigits(input.guardianPhone);
  if (phone === undefined || guardian === undefined) return null;
  if (input.role === "parent") {
    return phone ? { phone, guardianPhone: null } : null;
  }
  const own = ownNumber(phone, [guardian]);
  if (own) return { phone: own, guardianPhone: null };
  return guardian ? { phone: null, guardianPhone: guardian } : null;
}

/** 주소가 이미 있으면 "exists" 이고 그 계정은 건드리지 않는다. */
async function createAuthUser(
  admin: SupabaseClient,
  loginId: string,
  name: string,
  role: string,
): Promise<{ id: string } | "exists" | "failed"> {
  try {
    const { data, error } = await admin.auth.admin.createUser({
      email: syntheticEmail(loginId),
      email_confirm: true,
      user_metadata: { name, full_name: name, member_type: role },
    });
    if (error?.code === "email_exists") return "exists";
    return !error && data.user ? { id: data.user.id } : "failed";
  } catch {
    return "failed";
  }
}

async function deleteCreated(admin: SupabaseClient, profileId: string) {
  try {
    const { error } = await admin.auth.admin.deleteUser(profileId);
    if (!error) return;
  } catch {}
  console.error("[issued-account] auth user not deleted", { profileId });
}

/** 답을 받지 못한 DB 호출이 커밋됐는지 읽는다. */
async function readCommitted(
  admin: SupabaseClient,
  profileId: string,
): Promise<"yes" | "no" | "unknown"> {
  try {
    const { data, error } = await admin
      .from("issued_accounts")
      .select("profile_id")
      .eq("profile_id", profileId)
      .maybeSingle();
    if (error) return "unknown";
    return data ? "yes" : "no";
  } catch {
    return "unknown";
  }
}

async function callIssue(admin: SupabaseClient, args: Record<string, unknown>) {
  try {
    const { error } = await admin.rpc("fn_issue_account", args);
    return error;
  } catch {
    return { code: "", message: "" };
  }
}

export async function issueAccount(
  admin: SupabaseClient,
  actor: Actor,
  input: z.input<typeof issueSchema>,
): Promise<IssueOutcome> {
  const parsed = issueSchema.safeParse(input);
  const phones = parsed.success ? storedPhones(parsed.data) : null;
  const fail = (code: IssueFailure): IssueOutcome => ({
    status: "failed",
    key: input.key,
    code,
  });
  if (!parsed.success || !phones) return fail("INVALID_INPUT");
  const { key, yearDigits, role, name, credential } = parsed.data;

  const first = credential ?? newCredential(yearDigits);
  const { tempPassword } = first;
  const { hash, expiresAt } = await newTempSecret(tempPassword);
  let loginId = first.loginId;

  for (let attempt = 0; attempt < ID_ATTEMPTS; attempt++) {
    if (attempt > 0) loginId = newCredential(yearDigits).loginId;
    const created = await createAuthUser(admin, loginId, name, role);
    if (created === "exists") continue;
    if (created === "failed") return fail("AUTH_FAILED");

    const profileId = created.id;
    const issued = (status: "issued" | "unknown"): IssueOutcome => ({
      status,
      key,
      profileId,
      loginId,
      tempPassword,
      tempExpiresAt: expiresAt,
    });
    const error = await callIssue(admin, {
      p_actor: actor.userId,
      p_ip: actor.ip,
      p_profile_id: profileId,
      p_login_id: loginId,
      p_member_type: role,
      p_name: name,
      p_phone: phones.phone,
      p_guardian_phone: phones.guardianPhone,
      p_school_name: parsed.data.schoolName,
      p_birth_date: parsed.data.birthDate,
      p_time_zone: parsed.data.timeZone,
      p_temp_hash: hash,
      p_temp_expires_at: expiresAt,
    });
    if (!error) return issued("issued");

    if (!REFUSALS.has(error.code)) {
      const committed = await readCommitted(admin, profileId);
      if (committed === "yes") return issued("issued");
      if (committed === "unknown") return issued("unknown");
      await deleteCreated(admin, profileId);
      return fail("DB_FAILED");
    }
    await deleteCreated(admin, profileId);
    // 다른 회원이 이미 쓰는 아이디면 새 아이디로 다시 한다.
    if (error.message !== "profiles_username_unique_idx") {
      return fail(refusal(error));
    }
  }
  return fail("ID_TAKEN");
}
