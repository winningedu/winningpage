// kakao_links 읽기와 쓰기. 카카오 회원번호로만 회원을 찾는다(결정 9).

import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, test } from "vitest";
import {
  clearGeneratedPassword,
  deleteLinkByKakaoId,
  deleteLinkByUser,
  findKakaoIdByUser,
  findUserByKakaoId,
  hasPassword,
  insertLink,
  isKakaoExcluded,
} from "#api/_lib/auth/kakao/links.js";
import {
  createFakeAdmin,
  createKitState,
  type KitState,
} from "#api/_lib/console/consoleTestKit.js";

let kit: KitState;
let db: SupabaseClient;

beforeEach(() => {
  kit = createKitState();
  db = createFakeAdmin(kit) as unknown as SupabaseClient;
});

describe("찾기", () => {
  test("카카오 회원번호로 연결된 회원 id 를 찾는다", async () => {
    kit.rows.kakao_links = (f) =>
      f.kakao_id === 4012345678
        ? { user_id: "u1", kakao_id: 4012345678 }
        : null;
    await expect(findUserByKakaoId(db, 4012345678)).resolves.toBe("u1");
    await expect(findUserByKakaoId(db, 1)).resolves.toBeNull();
  });

  test("회원 id 로 연결된 카카오 회원번호를 찾는다", async () => {
    kit.rows.kakao_links = (f) =>
      f.user_id === "u1" ? { user_id: "u1", kakao_id: 77 } : null;
    await expect(findKakaoIdByUser(db, "u1")).resolves.toBe(77);
    await expect(findKakaoIdByUser(db, "u2")).resolves.toBeNull();
  });

  test("읽기 오류는 던진다(연결이 없는 것으로 보지 않는다)", async () => {
    kit.rows.kakao_links = () => {
      throw new Error("db down");
    };
    await expect(findUserByKakaoId(db, 1)).rejects.toThrow();
  });
});

describe("insertLink", () => {
  test("행을 넣고 linked 를 준다", async () => {
    await expect(insertLink(db, "u1", 77)).resolves.toBe("linked");
    expect(kit.inserts).toEqual([
      { table: "kakao_links", row: { user_id: "u1", kakao_id: 77 } },
    ]);
  });

  test("카카오 회원번호가 이미 다른 회원에 있으면 kakao_taken", async () => {
    kit.insertErrors.kakao_links = {
      code: "23505",
      message:
        'duplicate key value violates unique constraint "kakao_links_kakao_id_key"',
    };
    await expect(insertLink(db, "u1", 77)).resolves.toBe("kakao_taken");
  });

  test("이 회원에게 이미 카카오가 있으면 user_taken", async () => {
    kit.insertErrors.kakao_links = {
      code: "23505",
      message:
        'duplicate key value violates unique constraint "kakao_links_pkey"',
    };
    await expect(insertLink(db, "u1", 77)).resolves.toBe("user_taken");
  });

  test("그 밖의 오류는 던진다", async () => {
    kit.insertErrors.kakao_links = { code: "23503", message: "fk" };
    await expect(insertLink(db, "u1", 77)).rejects.toThrow();
  });
});

describe("지우기", () => {
  test("회원 id 로 지운다", async () => {
    await deleteLinkByUser(db, "u1");
    expect(kit.deletes).toEqual([
      { table: "kakao_links", filters: { user_id: "u1" } },
    ]);
  });

  test("카카오 회원번호로 지우고 지운 행의 회원 id 를 준다(연결 해제 웹훅)", async () => {
    kit.rows.kakao_links = (f) =>
      f.kakao_id === 77 ? [{ user_id: "u1" }] : [];
    await expect(deleteLinkByKakaoId(db, 77)).resolves.toBe("u1");
    expect(kit.deletes).toEqual([
      { table: "kakao_links", filters: { kakao_id: 77 } },
    ]);
    await expect(deleteLinkByKakaoId(db, 78)).resolves.toBeNull();
  });

  test("지우기 오류는 던진다", async () => {
    kit.deleteErrors.kakao_links = { message: "boom" };
    await expect(deleteLinkByUser(db, "u1")).rejects.toThrow();
  });
});

describe("hasPassword, isKakaoExcluded", () => {
  test("fn_user_has_password 결과를 준다", async () => {
    const calls: unknown[] = [];
    kit.rpc.fn_user_has_password = (args) => {
      calls.push(args);
      return { data: false, error: null };
    };
    await expect(hasPassword(db, "u1")).resolves.toBe(false);
    expect(calls).toEqual([{ p_user_id: "u1" }]);
    kit.rpc.fn_user_has_password = () => ({ data: true, error: null });
    await expect(hasPassword(db, "u1")).resolves.toBe(true);
  });

  test("fn_user_has_password 오류나 불리언이 아닌 값은 던진다", async () => {
    kit.rpc.fn_user_has_password = () => ({
      data: null,
      error: { code: "XX000" },
    });
    await expect(hasPassword(db, "u1")).rejects.toThrow();
    kit.rpc.fn_user_has_password = () => ({ data: null, error: null });
    await expect(hasPassword(db, "u1")).rejects.toThrow();
  });

  test("fn_kakao_clear_generated_password 가 true 면 조용히 끝난다", async () => {
    const calls: unknown[] = [];
    kit.rpc.fn_kakao_clear_generated_password = (args) => {
      calls.push(args);
      return { data: true, error: null };
    };
    await expect(clearGeneratedPassword(db, "u1")).resolves.toBeUndefined();
    expect(calls).toEqual([{ p_user_id: "u1" }]);
  });

  test("fn_kakao_clear_generated_password 오류나 false 는 던진다", async () => {
    kit.rpc.fn_kakao_clear_generated_password = () => ({
      data: null,
      error: { code: "XX000" },
    });
    await expect(clearGeneratedPassword(db, "u1")).rejects.toThrow();
    kit.rpc.fn_kakao_clear_generated_password = () => ({
      data: false,
      error: null,
    });
    await expect(clearGeneratedPassword(db, "u1")).rejects.toThrow();
  });

  test("선생님(teachers), 관리자(admin_members, role admin)는 카카오 대상이 아니다", async () => {
    kit.rows.teachers = (f) =>
      f.profile_id === "t1" ? { profile_id: "t1" } : null;
    kit.rows.admin_members = (f) =>
      f.profile_id === "a1" ? { profile_id: "a1" } : null;
    kit.rows.profiles = (f) =>
      f.id === "r1" ? { role: "admin" } : { role: "user" };
    await expect(isKakaoExcluded(db, "t1")).resolves.toBe(true);
    await expect(isKakaoExcluded(db, "a1")).resolves.toBe(true);
    await expect(isKakaoExcluded(db, "r1")).resolves.toBe(true);
    await expect(isKakaoExcluded(db, "u1")).resolves.toBe(false);
  });

  test("프로필이 없어도 대상 여부를 정한다", async () => {
    await expect(isKakaoExcluded(db, "u1")).resolves.toBe(false);
  });

  test("읽기 오류는 던진다(대상으로 보지 않는다)", async () => {
    kit.rows.admin_members = () => {
      throw new Error("db down");
    };
    await expect(isKakaoExcluded(db, "u1")).rejects.toThrow();
  });
});
