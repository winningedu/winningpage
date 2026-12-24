import { useEffect, useMemo } from "react";
import { useTermRows } from "@/lib/site/hooks";

// 약관·동의서 전문 — public.terms(code당 활성 1건) 단일 원본. 하드코딩 사본 없음:
// 조회 실패·행 누락이면 error를 돌려주고 호출부는 안내 문구만 보여준다.
interface TermsDoc {
  code: string;
  title: string;
  content: string;
  effectiveFrom: string;
  route: string | null;
}

interface UseTermsDocsResult<C extends string> {
  docs: Record<C, TermsDoc> | null;
  loading: boolean;
  error: string | null;
}

const TERMS_LOAD_ERROR =
  "문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";

// 여러 code를 한 번에 조회한다. 요청한 code가 하나라도 없으면(비활성·미시드) 전체를
// 실패로 본다 — 일부만 렌더하면 어느 문서에 동의하는지 불분명해진다.
export function useTermsDocs<C extends string>(
  codes: readonly C[],
): UseTermsDocsResult<C> {
  // 호출부가 배열 리터럴을 넘겨도 재조회하지 않도록 내용 기준 키로 의존한다.
  const key = codes.join(",");
  const query = useTermRows(key);
  const { data, error: fetchError, isPending } = query;

  const found = useMemo(() => {
    const docs = {} as Record<C, TermsDoc>;
    for (const row of data?.items ?? []) {
      if (!row.content) continue;
      docs[row.code as C] = {
        code: row.code,
        title: row.title,
        content: row.content,
        effectiveFrom: row.effective_from,
        route: row.route,
      };
    }
    return docs;
  }, [data]);
  const missing = key.split(",").filter((c) => !(c in found));
  const failed = !isPending && (fetchError !== null || missing.length > 0);

  const missingList = missing.join(", ");
  useEffect(() => {
    if (failed) {
      console.warn(
        "약관 조회 실패:",
        fetchError?.message ?? `누락 code: ${missingList}`,
      );
    }
  }, [failed, fetchError, missingList]);

  if (isPending) return { docs: null, loading: true, error: null };
  if (failed) return { docs: null, loading: false, error: TERMS_LOAD_ERROR };
  return { docs: found, loading: false, error: null };
}

export function useTermsDoc(code: string) {
  const { docs, loading, error } = useTermsDocs([code]);
  return { doc: docs ? docs[code] : null, loading, error };
}
