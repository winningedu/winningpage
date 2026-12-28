// 서비스별 요약 카드. 개인종합코칭 화면과 회원의 종합현황표가 함께 쓴다.

import type {
  ServiceCard,
  ServiceKey,
} from "@winning/shared/console/coaching.js";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import Chip from "@/pages/console/Chip";

const TONE = {
  neutral: "Neutral",
  success: "Success",
  warning: "Warning",
} as const;

/** 서비스별 요약 카드. 이용 전 카드에는 상세 창 버튼이 없다. */
export default function ServiceCards({
  cards,
  onOpen,
  renderEntry,
}: {
  cards: ServiceCard[];
  /** 개인종합코칭 화면만 넘긴다. 없으면 상세 창 버튼과 그 안내가 없다. */
  onOpen?: ((service: ServiceKey) => void) | undefined;
  /** 카드의 학생 계정 들어가기 칸. 이용 전 카드에도 그린다. */
  renderEntry?: ((service: ServiceKey) => ReactNode) | undefined;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label="서비스별 요약">
      <div className="flex flex-col gap-1">
        <h2 className="text-app-card-title font-semibold text-ink-strong">
          서비스별 요약
        </h2>
        {onOpen && (
          <p className="text-app-caption text-ink-sub">
            카드마다 상세 창을 열어 자세히 볼 수 있어요
          </p>
        )}
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {cards.map((c) => (
          <li
            key={c.service}
            className="flex flex-col gap-3 rounded-2xl bg-goal-cardTone-neutral p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-app-card-title font-semibold text-ink-strong">
                {c.name}
              </h3>
              <Chip tone={c.state === "not_joined" ? "Disabled" : TONE[c.tone]}>
                {c.chip}
              </Chip>
            </div>
            {c.value && (
              <p className="text-[1.75rem] leading-tight font-bold text-ink-strong">
                {c.value}
              </p>
            )}
            {c.detail && (
              <p className="text-app-label text-ink-sub">{c.detail}</p>
            )}
            <div className="flex flex-wrap items-start gap-2 empty:hidden">
              {onOpen && c.state === "using" && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onOpen(c.service)}
                  className="rounded-lg"
                >
                  상세 창 열기
                </Button>
              )}
              {renderEntry?.(c.service)}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
