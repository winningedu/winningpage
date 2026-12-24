// GET /api/console/me. 셸 가드가 한 번 읽어 아래 화면들에 context 로 내려준다.

import { useQuery } from "@tanstack/react-query";
import { CONSOLE_ERROR } from "@winning/shared/console/contract.js";
import {
  type ConsoleMe,
  meResponseSchema,
} from "@winning/shared/console/me.js";
import { createContext, useContext } from "react";
import { ApiError, api } from "@/lib/http/client";
import { gradeLabel, isAcademyOrg } from "@/pages/console/classLabel";
import type { GradeLabeler } from "@/pages/console/types";

type ConsoleMeResult =
  | { state: "ok"; me: ConsoleMe }
  | { state: "unauth" }
  | { state: "noaccess" };

interface ConsoleMeContextValue {
  me: ConsoleMe;
  /** 기관명처럼 바뀐 값을 다시 읽는다(교 #231). */
  reload: () => Promise<void>;
}

export const CONSOLE_ME_KEY = ["console", "me"] as const;

async function fetchMe(signal: AbortSignal): Promise<ConsoleMeResult> {
  try {
    const me = await api.get("console/me", { signal }).json(meResponseSchema);
    return { state: "ok", me };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401)
      return { state: "unauth" };
    if (
      error instanceof ApiError &&
      error.status === 403 &&
      error.code === CONSOLE_ERROR.NOT_CONSOLE
    )
      return { state: "noaccess" };
    throw error;
  }
}

export function useConsoleMeQuery() {
  return useQuery({
    queryKey: CONSOLE_ME_KEY,
    queryFn: ({ signal }) => fetchMe(signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export const ConsoleMeContext = createContext<ConsoleMeContextValue | null>(
  null,
);

export function useConsoleMe(): ConsoleMeContextValue {
  const value = useContext(ConsoleMeContext);
  if (!value) throw new Error("useConsoleMe must be used inside ConsoleGate");
  return value;
}

/** 학교가 아닌 기관이면 true. 다학년 학급과 "고1" 표기는 학원만 쓴다. */
export function useIsAcademy(): boolean {
  return isAcademyOrg(useConsoleMe().me.tenant.orgType);
}

export function useIsPremium(): boolean {
  return useConsoleMe().me.tenant.isPremium;
}

/** 학원 기관만 "고1" 그대로, 학교는 "1학년". 학년 없는 학급은 "다학년". */
export function useGradeLabel(): GradeLabeler {
  const academy = useIsAcademy();
  return (grade) => gradeLabel(grade, academy);
}
