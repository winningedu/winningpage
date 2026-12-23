import type { Tables } from "@winning/core/db/database.types.js";
import { useEffect, useMemo, useState } from "react";
import type { NavigateFunction } from "react-router";
import { useMyProfile } from "@/lib/mypage/hooks";
import { supabase } from "@/lib/supabase";

// payment 쪽 훅(useMyPageOrders, usePendingOrderCount)도 이 타입을 가져간다. 그 파일들이 step 6 에서
// 정리되면 pages/mypage/types.ts 로 옮긴다.
export interface SessionUser {
  id: string;
  email?: string;
}

// profiles 테이블 행 — 생성 타입(Tables<"profiles">)에서 파생시켜 null 가능
// 여부가 실제 스키마와 어긋나지 않게 한다(role만 NOT NULL이라 string).
type Profile = Pick<
  Tables<"profiles">,
  | "id"
  | "name"
  | "email"
  | "phone"
  | "region"
  | "school_type"
  | "school_name"
  | "member_type"
  | "role"
>;

function withTimeout<T, F = null>(
  promise: PromiseLike<T>,
  ms: number,
  fallbackValue: F = null as F,
): Promise<T | F> {
  return Promise.race([
    promise,
    new Promise<F>((resolve) => {
      window.setTimeout(() => resolve(fallbackValue), ms);
    }),
  ]);
}

// 로그인 세션 + 프로필(GET /api/mypage/profile). 세션이 없으면 /login으로 리다이렉트한다.
export function useMyPageProfile(navigate: NavigateFunction) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);

  useEffect(() => {
    let alive = true;

    async function loadSession() {
      setSessionLoading(true);

      try {
        const sessionResult = await withTimeout(
          supabase.auth.getSession(),
          3500,
          {
            data: { session: null },
          },
        );
        const currentUser = sessionResult?.data?.session?.user;

        if (!alive) return;

        if (!currentUser) {
          navigate("/login", { replace: true });
          return;
        }

        setUser(currentUser);
      } catch (error) {
        console.error("마이페이지 로딩 오류:", error);
      } finally {
        if (alive) setSessionLoading(false);
      }
    }

    loadSession();

    return () => {
      alive = false;
    };
  }, [navigate]);

  const query = useMyProfile(user !== null);
  const loadedProfile = query.data;

  const profile = useMemo<Profile | null>(() => {
    if (!user) return null;
    // 읽기에 실패하면(loadedProfile 없음) 세션 정보로 채운다.
    // profiles.role은 DEFAULT 'user' NOT NULL(baseline.sql:7043).
    return {
      id: loadedProfile?.id || user.id,
      name: loadedProfile?.name ?? null,
      email: loadedProfile?.email || user.email || "",
      phone: loadedProfile?.phone ?? null,
      region: loadedProfile?.region ?? null,
      school_type: loadedProfile?.school_type ?? null,
      school_name: loadedProfile?.school_name ?? null,
      member_type: loadedProfile?.member_type ?? null,
      role: loadedProfile?.role ?? "user",
    };
  }, [user, loadedProfile]);

  const loading = sessionLoading || (user !== null && query.isPending);

  return { user, profile, loading };
}
