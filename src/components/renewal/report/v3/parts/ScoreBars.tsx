import type { ScoreBar } from "@winning/core/diagnosis-v3/types.js";
import CopyText from "@/components/renewal/report/v3/parts/CopyText";
import { joinCopyLines } from "@/components/renewal/report/v3/parts/lineBreak";
import StatusBadge, {
  STATE_FILL_CLASS,
} from "@/components/renewal/report/v3/parts/StatusBadge";

interface ScoreBarsProps {
  /** in display order as the payload gives it (22 r58, r65) */
  bars: readonly ScoreBar[];
}

const SCORE_MAX = 100;

/** Horizontal 0 to 100 bars with score and state label. */
export default function ScoreBars({ bars }: ScoreBarsProps) {
  return (
    <ul className="flex flex-col gap-3">
      {bars.map((bar) => {
        const state = bar.stateCode;
        return (
          <li
            key={bar.code}
            className="grid grid-cols-[minmax(0,1fr)_2.5rem_auto] items-center gap-x-3 gap-y-2 text-sm sm:grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2.5rem_auto]"
          >
            <span className="text-ink-strong">
              <CopyText text={bar.label} />
            </span>
            <div
              role="img"
              aria-label={`${joinCopyLines(bar.label)} ${bar.score}`}
              className="order-last col-span-3 h-2 overflow-hidden rounded-full bg-surface-muted sm:order-none sm:col-span-1"
            >
              <div
                className={`h-full rounded-full ${STATE_FILL_CLASS[state]}`}
                style={{ width: `${(bar.score / SCORE_MAX) * 100}%` }}
              />
            </div>
            <span className="text-right font-semibold tabular-nums">
              {bar.score}
            </span>
            <StatusBadge state={state}>
              <CopyText text={bar.state} />
            </StatusBadge>
          </li>
        );
      })}
    </ul>
  );
}
