// kakao_links 읽기와 쓰기, 비밀번호 유무, 선생님 여부. 카카오 회원번호로만 회원을 찾는다(이메일, 휴대폰으로 찾지 않는다).
// 회원 하나에 카카오 하나, 카카오 하나에 회원 하나는 표의 키(user_id primary key, kakao_id unique)가 지킨다. 동시 연결은 insert 의 23505 가 가른다.

import type { SupabaseClient } from "@supabase/supabase-js";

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

export async function deleteLinkByKakaoId(
  db: SupabaseClient,
  kakaoId: number,
): Promise<void> {
  const { error } = await db.from(TABLE).delete().eq("kakao_id", kakaoId);
  if (error) throw dbError("delete", error);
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

/** 선생님 계정은 카카오 대상이 아니다(결정 8). */
export async function isTeacher(
  db: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("teachers")
    .select("profile_id")
    .eq("profile_id", userId)
    .maybeSingle();
  if (error) throw dbError("teacher", error);
  return data !== null;
}
