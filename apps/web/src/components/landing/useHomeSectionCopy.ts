import { useMemo } from "react";
import { useHomeSectionCopyRows, useQueryErrorLog } from "@/lib/site/hooks";

export type SectionKey = "acceptance" | "services" | "mentor";

// 섹션 컴포넌트 props 형태 그대로다. 값이 없는 필드는 키 자체를 뺀다.
interface SectionCopy {
  eyebrow?: string;
  titleMain: string;
  titleSub?: string;
}

type HomeSectionCopies = Record<SectionKey, SectionCopy | null>;

interface CopyRow {
  section_key: string;
  eyebrow: string | null;
  title_main: string;
  title_sub: string | null;
}

const EMPTY: HomeSectionCopies = {
  acceptance: null,
  services: null,
  mentor: null,
};

function isSectionKey(key: string): key is SectionKey {
  return key in EMPTY;
}

function toCopy(row: CopyRow): SectionCopy {
  return {
    ...(row.eyebrow ? { eyebrow: row.eyebrow } : {}),
    titleMain: row.title_main,
    ...(row.title_sub ? { titleSub: row.title_sub } : {}),
  };
}

/** home_section_copy 3행을 1회 조회한다. 행이 없거나 조회 실패면 해당 섹션은 null. */
export function useHomeSectionCopy(): HomeSectionCopies {
  const { data, error } = useHomeSectionCopyRows();

  useQueryErrorLog(error, "랜딩 섹션 제목 조회 오류:");

  return useMemo(() => {
    const next: HomeSectionCopies = { ...EMPTY };
    for (const row of data?.items ?? []) {
      if (isSectionKey(row.section_key)) next[row.section_key] = toCopy(row);
    }
    return next;
  }, [data]);
}
