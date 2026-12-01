import { useEffect, useState } from "react";
import CountUpNumber from "@/components/CountUpNumber";
import type { AdmissionCaseLogoRow } from "@/pages/admission/admissionCaseData";
import {
  computeAcceptanceAverage,
  DEFAULT_HERO_SCOPE,
  DEFAULT_HERO_SCOPE_CONFIG,
  fetchAcceptanceRates,
  fetchAdmissionCaseLogos,
  HERO_SCOPES,
} from "@/pages/admission/admissionCaseData";

interface LogoItem {
  key: string;
  src: string;
  name: string;
  heightRem: number;
  widthRem?: number;
  opacity: number;
  rowNo?: number;
}

interface AcceptanceRateHeroProps {
  scope?: string;
  // QA 시트(입시정보 카테고리) 반영 — 페이지별로 통계 숫자·로고 스트립을
  // 완전히 끌 수 있게 하는 스위치. 기본값은 기존 동작(둘 다 노출) 그대로다.
  showRates?: boolean;
  showLogos?: boolean;
  // 지정하면 조회한 합격률 숫자 대신 이 정적 문구를 노출한다(showRates=true일 때만 의미가 있다).
  headlineOverride?: string;
}

function toLogoItems(dbRows: AdmissionCaseLogoRow[]): LogoItem[] {
  return dbRows.map((row) => ({
    key: row.id,
    src: row.logo_url,
    name: row.name,
    heightRem: Number(row.display_height_rem) || 2,
    // widthRem 미지정 — DB 행은 width 컬럼이 없다(exactOptionalPropertyTypes라 undefined 명시 대신 키 자체를 생략).
    opacity: Number(row.opacity) || 1,
    // row_no 없거나 2가 아니면 1행으로 취급 — 마이그레이션 미적용 환경 대비.
    rowNo: Number(row.row_no) === 2 ? 2 : 1,
  }));
}

// DB 로고는 sort_order 순 정렬된 상태로 들어온다 — row_no(1|2) 기준으로만 줄을 나누고
// 줄 내부 순서는 재정렬하지 않는다.
function splitIntoTwoRows(list: LogoItem[]): [LogoItem[], LogoItem[]] {
  const row1: LogoItem[] = [];
  const row2: LogoItem[] = [];
  list.forEach((item) => {
    (item.rowNo === 2 ? row2 : row1).push(item);
  });
  return [row1, row2];
}

function LogoRow({ logos }: { logos: LogoItem[] }) {
  if (!logos || logos.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-8">
      {logos.map((logo) => (
        <img
          key={logo.key}
          src={logo.src}
          alt={logo.name}
          loading="lazy"
          className="shrink-0 object-contain"
          // 동적 Tailwind 클래스(h-[${x}rem])는 JIT가 못 잡아 무크기가 된다.
          // DB 값에서 오는 치수는 반드시 inline style로 준다.
          style={{
            height: `${logo.heightRem}rem`,
            width: logo.widthRem ? `${logo.widthRem}rem` : "auto",
            opacity: logo.opacity,
          }}
        />
      ))}
    </div>
  );
}

export default function AcceptanceRateHero({
  scope = DEFAULT_HERO_SCOPE,
  showRates = true,
  showLogos = true,
  headlineOverride,
}: AcceptanceRateHeroProps) {
  const { heroLabel } = HERO_SCOPES[scope] || DEFAULT_HERO_SCOPE_CONFIG;
  // 폴백 수치 없음(QA 시트 2026-08-21) — 숫자 블록은 DB 조회 결과가 도착해
  // 실제 값이 있을 때만 나타난다. 첫 페인트에는 렌더되지 않는다.
  const [rates, setRates] = useState<{ year: number; rate: number }[]>([]);
  // 폴백 로고 없음(QA 시트 2026-08-21) — DB 조회 결과가 도착해 실제 로고가 있을 때만 채워진다.
  const [logoRows, setLogoRows] = useState<LogoItem[][]>([]);

  // 정적 문구 모드(headlineOverride)이거나 showRates=false면 숫자를 아예 쓰지 않으므로 조회를 건너뛴다.
  const shouldFetchRates = showRates && !headlineOverride;

  useEffect(() => {
    let alive = true;

    (async () => {
      const [rateRows, logoDbRows] = await Promise.all([
        shouldFetchRates ? fetchAcceptanceRates(scope) : Promise.resolve([]),
        showLogos ? fetchAdmissionCaseLogos() : Promise.resolve(null),
      ]);
      if (!alive) return;

      // rateRows: 조회 실패도 빈 배열(폴백 수치 없음), 정상 응답이면 0건이어도
      // 빈 배열이 그대로 온다 — 어느 쪽이든 값이 없으면 숫자 블록을 렌더하지 않는다.
      if (shouldFetchRates) setRates(rateRows);

      // logoDbRows === null: 조회 실패 → 빈 상태(초기값) 그대로 유지, 로고 스트립 렌더 안 함.
      // logoDbRows가 배열이면 정상 응답 → 그대로 반영(0건이면 빈 배열 → 스트립 숨김).
      if (showLogos && logoDbRows !== null) {
        setLogoRows(
          logoDbRows.length > 0
            ? splitIntoTwoRows(toLogoItems(logoDbRows))
            : [],
        );
      }
    })();

    return () => {
      alive = false;
    };
  }, [scope, shouldFetchRates, showLogos]);

  const years = rates.length;
  const average = computeAcceptanceAverage(rates);
  const showHeadline = showRates && Boolean(headlineOverride);
  const showNumbers = showRates && !headlineOverride && years > 0;
  const showLogoStrip = showLogos && logoRows.some((row) => row.length > 0);

  // 숫자·문구·로고를 전부 끄면 빈 여백만 남기지 않고 히어로 섹션 자체를 렌더하지 않는다.
  if (!showHeadline && !showNumbers && !showLogoStrip) return null;

  return (
    <section className="pt-16 sm:pt-20 md:pt-25">
      <div className="mx-auto w-full max-w-content px-5 text-center sm:px-8">
        {showHeadline && (
          <p className="break-keep text-2xl font-semibold leading-[1.4] tracking-[-0.02em] text-ink sm:text-[2.25rem]">
            {headlineOverride}
          </p>
        )}

        {showNumbers && (
          // 시안(1882:6520) 실측: 아이브로·라벨은 좌측선이 같은 하나의 컬럼이고
          // (아이브로가 그룹 중앙 정렬이 아니다), 숫자·%는 그 오른쪽에 붙는다.
          // 숫자가 라벨보다 커서(leading-none이어도) 행 높이를 부풀리지 않도록
          // 컬럼과 숫자 그룹을 items-end로 바닥만 맞추고, 잉크 하단 차이(≈9.7px)는
          // 숫자 그룹에 별도 translate-y로 준다.
          <div className="mt-3 flex flex-col items-center gap-2 sm:mt-4 sm:flex-row sm:items-end sm:justify-center sm:gap-[1.2125rem]">
            {/* 시안 잉크 간격 18.6px, leading 합 14.1px 보정 → 박스 간격 4.5px(0.28125rem) */}
            <div className="flex flex-col items-center gap-2 sm:items-start sm:gap-[0.28125rem]">
              <p className="text-xl font-semibold leading-[1.4] tracking-[-0.02em] text-accent">
                {years}개년 평균
              </p>
              <span className="text-2xl font-semibold leading-[1.4] tracking-[-0.02em] text-ink sm:text-[2.25rem]">
                {heroLabel}
              </span>
            </div>
            <span className="flex items-end gap-1 sm:translate-y-[0.60625rem] sm:gap-[0.55625rem]">
              <CountUpNumber
                value={average}
                decimals={1}
                srLabel={`${average.toFixed(1)}퍼센트`}
                className="text-[3.5rem] font-semibold leading-none tracking-[-0.03em] text-accent sm:text-[5rem]"
              />
              {/* % 잉크 하단이 라벨보다 4.8px 아래여야 함(현재 12.7px 초과분 7.9px 보정) → pb-4 */}
              <span
                aria-hidden="true"
                className="pb-1 text-xl font-semibold leading-none text-ink sm:pb-4"
              >
                %
              </span>
            </span>
          </div>
        )}

        {showLogoStrip && (
          <div
            className={
              showHeadline || showNumbers
                ? "mt-12 flex flex-col items-center gap-8 sm:mt-25.25"
                : "flex flex-col items-center gap-8"
            }
          >
            {logoRows.map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: logoRows는 로고 배열을 고정 개수로 청크한 정적 목록 — 재정렬·추가·삭제 없이 렌더할 때마다 같은 순서로 재생성된다.
              <LogoRow key={index} logos={row} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
