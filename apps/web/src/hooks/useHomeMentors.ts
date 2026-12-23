import type { homeMentorsItem } from "@winning/shared/site/home-mentors.js";
import { useMemo } from "react";
import type { z } from "zod";
import { site } from "@/config/site";
import { useHomeMentorRows, useQueryErrorLog } from "@/lib/site/hooks";

// home_mentor_strategies row → MentorSection/MentorCard 정규화 (Home.tsx에서 추출).
// fetch+정규화 로직의 단일 소유처, Home.tsx 랜딩과 프리미엄(A 프로그램) 랜딩 섹션 9, 콜멘토 랜딩이
// 같은 정규화를 공유한다.

interface MentorPhotoLayout {
  top: number;
  left: number;
  width: number;
  height: number;
  crop?: { top: string; height: string };
}

type MentorRow = z.output<typeof homeMentorsItem>;

export type NormalizedMentor = MentorRow & {
  title_lines: string[] | null;
  photo: MentorPhotoLayout | null;
};

function isPhotoLayout(value: unknown): value is MentorPhotoLayout {
  return (
    typeof value === "object" &&
    value !== null &&
    ["top", "left", "width", "height"].every((key) =>
      Number.isFinite(Reflect.get(value, key)),
    )
  );
}

// title_lines가 문자열(JSON)로 오는 경우 방어 파싱 — 실패/비배열이면 null(카드 미노출 유도)
export function normalizeMentorRow(row: MentorRow): NormalizedMentor {
  let titleLines = row.title_lines;
  if (typeof titleLines === "string") {
    try {
      titleLines = JSON.parse(titleLines);
    } catch {
      titleLines = null;
    }
  }
  const layout = row.photo_layout;

  return {
    ...row,
    title_lines:
      Array.isArray(titleLines) && titleLines.length > 0 ? titleLines : null,
    photo: isPhotoLayout(layout) ? layout : null,
  };
}

/**
 * home_mentor_strategies 활성 멘토 목록을 조회·정규화해 반환한다.
 * Home.tsx 랜딩 섹션과 프리미엄(A 프로그램) 랜딩 섹션 9가 공유하는 단일 fetch 소유처.
 * @param opts.enabled false면 fetch를 건너뛰고 빈 배열을 유지한다(Home.tsx의
 *   LANDING_PREVIEW처럼 정적 픽스처를 쓰는 소비자용 가드 — 기본값 true).
 */
export function useHomeMentors({ enabled = true }: { enabled?: boolean } = {}) {
  // 동의 확인 칸은 스쿨멘토만 읽는다(결정 25). 위닝 쿼리는 그대로 둔다.
  const { data, error, isPending } = useHomeMentorRows(site.features.b2bMenu, {
    enabled,
  });

  useQueryErrorLog(error, "멘토 조회 오류:");

  const mentors = useMemo(() => {
    const rows = data?.items ?? [];
    return (
      site.features.b2bMenu
        ? rows.filter((row) => row.consent_confirmed === true)
        : rows
    ).map(normalizeMentorRow);
  }, [data]);

  // loading은 조회 중, error는 조회 실패(스쿨멘토 홈이 영역 오류 안내를 보이는 데 쓴다).
  const status = error ? "error" : enabled && isPending ? "loading" : "ready";
  return { mentors, status } as const;
}
