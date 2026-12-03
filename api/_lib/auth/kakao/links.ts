// kakao_links 읽기와 쓰기, 비밀번호 유무, 카카오 대상 여부(선생님, 관리자 제외). 카카오 회원번호로만 회원을 찾는다(이메일, 휴대폰으로 찾지 않는다).
// 회원 하나에 카카오 하나, 카카오 하나에 회원 하나는 표의 키(user_id primary key, kakao_id unique)가 지킨다. 동시 연결은 insert 의 23505 가 가른다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { allInOrder } from "../../../../src/lib/concurrency/allInOrder.js";

const TABLE = "kakao_links";
const KAKAO_ID_UNIQUE = "kakao_links_kakao_id_key";
const USER_ID_UNIQUE = "kakao_links_pkey";

function dbError(step: string, error: { code?: string } | null): Error {
  return new Error(`kakao_links ${step} failed (${error?.code ?? "unknown"})`);
}

export async function findUserByKakaoId(
  db: SupabaseClient,
  kakaoId: number,
): Promise<string | null> {
  const { data, error } = await db
    .from(TABLE)
    .select("user_id")
    .eq("kakao_id", kakaoId)
    .maybeSingle();
  if (error) throw dbError("read", error);
  return (data?.user_id as string | undefined) ?? null;
}

export async function findKakaoIdByUser(
  db: SupabaseClient,
  userId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from(TABLE)
    .select("kakao_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw dbError("read", error);
  return (data?.kakao_id as number | undefined) ?? null;
}

/** 넣으면 linked. 카카오가 다른 회원에 있으면 kakao_taken, 이 회원에게 다른 카카오가 있으면 user_taken. */
export async function insertLink(
  db: SupabaseClient,
  userId: string,
  kakaoId: number,
): Promise<"linked" | "kakao_taken" | "user_taken"> {
  const { error } = await db
    .from(TABLE)
    .insert({ user_id: userId, kakao_id: kakaoId });
  if (!error) return "linked";
  if (error.code === "23505" && error.message.includes(KAKAO_ID_UNIQUE)) {
    return "kakao_taken";
  }
  if (error.code === "23505" && error.message.includes(USER_ID_UNIQUE)) {
    return "user_taken";
  }
  throw dbError("insert", error);
}

export async function deleteLinkByUser(
  db: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await db.from(TABLE).delete().eq("user_id", userId);
  if (error) throw dbError("delete", error);
}

/** 지운 행의 회원 id, 지운 행이 없으면 null. */
export async function deleteLinkByKakaoId(
  db: SupabaseClient,
  kakaoId: number,
): Promise<string | null> {
  const { data, error } = await db
    .from(TABLE)
    .delete()
    .eq("kakao_id", kakaoId)
    .select("user_id");
  if (error) throw dbError("delete", error);
  const userId = (data as { user_id?: unknown }[] | null)?.[0]?.user_id;
  return typeof userId === "string" ? userId : null;
}

/** 카카오로만 가입한 회원은 비밀번호가 없다. */
export async function hasPassword(
  db: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await db.rpc("fn_user_has_password", {
    p_user_id: userId,
  });
  if (error || typeof data !== "boolean") throw dbError("has_password", error);
  return data;
}

/**
 * createUser 에 password 를 주지 않으면 Auth 가 아무도 모르는 무작위 비밀번호를 만든다.
 * 카카오 연결이 있는 회원의 그 값을 비워 "비밀번호 없음"으로 돌린다. 지운 행이 없으면(연결 행이 없다) 던진다.
 */
export async function clearGeneratedPassword(
  db: SupabaseClient,
  userId: string,
): Promise<void> {
  const { data, error } = await db.rpc("fn_kakao_clear_generated_password", {
    p_user_id: userId,
  });
  if (error || data !== true) throw dbError("clear_password", error);
}

async function hasRow(
  db: SupabaseClient,
  table: "teachers" | "admin_members",
  userId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from(table)
    .select("profile_id")
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) throw dbError(table, error);
  return data !== null;
}

async function isAdminRole(
  db: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw dbError("profile_role", error);
  return (data as { role?: unknown } | null)?.role === "admin";
}

/**
 * 선생님(결정 8)과 관리자(admin_members 행, profiles.role admin)는 카카오 대상이 아니다.
 * 연결 시작, 연결 로그인, 세션 발급이 이 판정으로 막는다. 읽기 오류는 던진다(대상으로 보지 않는다).
 */
export async function isKakaoExcluded(
  db: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const found = await allInOrder(
    hasRow(db, "teachers", userId),
    hasRow(db, "admin_members", userId),
    isAdminRole(db, userId),
  );
  return found.some(Boolean);
}
