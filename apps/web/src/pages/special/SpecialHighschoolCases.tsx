import {
  SPECIAL_HS_PAGE_SIZE,
  SPECIAL_HS_TYPES,
} from "@winning/shared/board/admission-cases.js";
import { parsePage } from "@winning/shared/common/pagination.js";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import AcceptanceRateHero from "@/components/admission/AcceptanceRateHero";
import Pager from "@/components/Pager";
import SpecialHighschoolCaseCard from "@/components/special/SpecialHighschoolCaseCard";
import { useSpecialHighschoolCases } from "@/lib/board/hooks";
import {
  SPECIAL_HS_DESCRIPTION,
  SPECIAL_HS_TABS,
} from "@/pages/special/specialHighschoolData";

// special_highschool_cases 행 — 이 화면이 실제로 읽는 필드만 좁혀서 둔다.
interface SpecialHighschoolCaseRow {
  id: string | number;
  school_type?: string;
  year?: number | string;
  result_label?: string;
  student_name?: string;
  middle_school?: string;
  school_name?: string;
  sort_order?: number;
  created_at?: string;
  [key: string]: unknown;
}

const TABPANEL_ID = "special-hs-tabpanel";

export default function SpecialHighschoolCases() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePage(searchParams.get("page"));
  const type = SPECIAL_HS_TYPES.find(
    (item) => item === searchParams.get("type"),
  );
  const tab = type ?? "all";
  const casesQuery = useSpecialHighschoolCases(page, type);
  const rows: SpecialHighschoolCaseRow[] = casesQuery.data?.items ?? [];
  const loading = casesQuery.isPending;
  const totalPages = Math.ceil(
    (casesQuery.data?.total ?? 0) / SPECIAL_HS_PAGE_SIZE,
  );
  const listRef = useRef<HTMLDivElement>(null);

  // 로딩 중에는 '전체' 탭만 있다(types 가 비어 있다).
  const types: readonly string[] = casesQuery.data?.types ?? [];
  const visibleTabs = SPECIAL_HS_TABS.filter(
    (item) => item.key === "all" || types.includes(item.key),
  );

  // 없는 쪽이나 사례가 없는 유형의 주소는 1쪽으로 옮긴다. 이전 쪽 데이터로는 판단하지 않는다.
  const { data, isPlaceholderData } = casesQuery;
  useEffect(() => {
    if (!data || isPlaceholderData) return;
    const hasType = !type || data.types.includes(type);
    if (hasType && (page === 1 || data.items.length > 0)) return;
    setSearchParams(type && hasType ? { type } : {}, { replace: true });
  }, [data, isPlaceholderData, page, type, setSearchParams]);

  // 탭을 바꾸면 page 를 함께 지워 한 번의 이동으로 1쪽이 된다.
  function selectTab(key: string) {
    setSearchParams(key === "all" ? {} : { type: key });
  }

  function goToPage(next: number) {
    setSearchParams(
      type ? { type, page: String(next) } : { page: String(next) },
    );
    listRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  return (
    <main className="bg-white pt-16">
      <AcceptanceRateHero
        scope="special-highschool"
        showRates={false}
        showLogos={false}
      />

      <section className="pb-20 pt-16 sm:pb-24 sm:pt-20">
        <div className="mx-auto w-full max-w-content px-5 sm:px-8">
          <h1 className="break-keep text-2xl font-semibold leading-[1.3] tracking-[-0.02em] text-ink sm:text-[2.25rem]">
            특목고 합격 학생
          </h1>

          {/* QA 리뷰(2026-08-21) — 문단 폭은 풀폭 그대로 유지(고객 요청)하고, 긴 줄 보상으로
              leading만 1.4→1.6으로 늘린다. AdmissionCases.tsx도 같은 클래스를 쓰는 별도
              문단(공유 상수 아님)이라 그쪽도 동일하게 맞췄다. */}
          <p className="mt-5 break-keep text-base font-medium leading-[1.6] text-[#7A7A7A]">
            {SPECIAL_HS_DESCRIPTION}
          </p>

          <div
            className="mt-9 flex items-center gap-3 overflow-x-auto [scrollbar-width:none] sm:mt-11 sm:gap-4 [&::-webkit-scrollbar]:hidden"
            role="tablist"
          >
            {visibleTabs.map((item, index) => (
              <div
                key={item.key}
                className="flex shrink-0 items-center gap-3 sm:gap-4"
              >
                {index > 0 && (
                  <span className="h-6 w-px bg-line" aria-hidden="true" />
                )}
                <button
                  type="button"
                  id={`special-hs-tab-${item.key}`}
                  role="tab"
                  aria-selected={tab === item.key}
                  aria-controls={TABPANEL_ID}
                  onClick={() => selectTab(item.key)}
                  className={`whitespace-nowrap text-lg font-semibold leading-[1.3] sm:text-2xl tracking-[-0.02em] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${
                    tab === item.key ? "text-ink" : "text-line"
                  }`}
                >
                  {item.label}
                </button>
              </div>
            ))}
          </div>

          <div
            ref={listRef}
            className={`mt-9 scroll-mt-24 ${casesQuery.isPlaceholderData ? "opacity-50" : ""}`}
            id={TABPANEL_ID}
            role="tabpanel"
            aria-labelledby={`special-hs-tab-${tab}`}
          >
            {loading ? (
              <div className="py-24 text-center text-sm font-bold text-gray-400">
                불러오는 중입니다.
              </div>
            ) : rows.length === 0 ? (
              <div className="py-24 text-center text-sm font-bold text-gray-400">
                등록된 합격 사례가 없습니다.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-x-4.25 gap-y-[1.4625rem] sm:grid-cols-2 wide:grid-cols-4">
                {rows.map((row) => (
                  <SpecialHighschoolCaseCard key={row.id} row={row} />
                ))}
              </div>
            )}
          </div>

          <Pager
            look="board"
            page={page}
            totalPages={totalPages}
            onPageChange={goToPage}
          />
        </div>
      </section>
    </main>
  );
}
