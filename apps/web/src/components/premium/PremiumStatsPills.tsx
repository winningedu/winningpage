import type { ReactNode } from "react";
import PremiumSectionHeading from "@/components/premium/PremiumSectionHeading";
import {
  PREMIUM_CONTAINER_CLASS,
  PREMIUM_DARK_SECTION_BG_CLASS,
  PREMIUM_SECTION_PADDING_CLASS,
} from "@/components/premium/premiumTokens";

// §2 실적 pill 목록 — 데이터는 페이지가 premiumStaticData.ts의 PREMIUM_ACHIEVEMENTS를 그대로
// items로 내려준다(premium-db-decouple 이전엔 premium_achievements 테이블 조회였으나 테이블
// 자체가 drop됨). 0행이면 폴백 없이 섹션 자체를 렌더하지 않는다(no-fallback-constants).
interface PremiumStatsPillsProps {
  heading: ReactNode;
  items: { label: string; count: number }[];
  /** S 페이지 — 다크 배경, 흰 테두리/텍스트 pill. */
  variant?: "dark";
}

export default function PremiumStatsPills({
  heading,
  items,
  variant,
}: PremiumStatsPillsProps) {
  const isDark = variant === "dark";
  if (!items || items.length === 0) return null;

  return (
    <section
      className={`${isDark ? PREMIUM_DARK_SECTION_BG_CLASS : "bg-white"} ${PREMIUM_SECTION_PADDING_CLASS}`}
    >
      <div className={PREMIUM_CONTAINER_CLASS}>
        <PremiumSectionHeading
          heading={heading}
          tone={isDark ? "dark" : "light"}
        />
        {/* 제목-pill 간격 40px(시안 Figma 4050:3112) — 공용 PREMIUM_HEADING_GAP_CLASS(lg
            100px)는 이 섹션엔 너무 넓어 로컬 값으로 뗀다(QA 시트 행121/125). */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 sm:mt-8 lg:mt-10">
          {items.map((item) => (
            <span
              key={item.label}
              className={`whitespace-nowrap rounded-[2.5rem] border px-5 py-3 text-[1rem] ${isDark ? "border-white text-white" : "border-ink-strong text-ink"}`}
            >
              {item.label} {item.count}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
