// 매출/환불 관리의 기간 칸과 기간 선택 팝업(REV-01-1). 고른 기간은 "확인"을 눌러야 화면에 들어간다.
// 날짜는 모두 달력 날짜(YYYY-MM-DD)이고 "오늘"은 화면이 보는 사람의 브라우저 시간대로 정해 넘긴다.

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  dayLabel,
  formatPickerDate,
  monthWeeks,
  type PeriodPreset,
  presetRange,
  shiftMonth,
} from "@/pages/admin/revenue/periodRange";

type PickerTab = PeriodPreset | "last30" | "custom";

interface Props {
  from: string;
  to: string;
  todayYmd: string;
  onConfirm: (from: string, to: string) => void;
}

interface Draft {
  from: string | null;
  to: string | null;
}

interface MonthGridProps {
  month: string;
  todayYmd: string;
  draft: Draft;
  onPick: (ymd: string) => void;
}

const WEEKDAY_HEADS = ["일", "월", "화", "수", "목", "금", "토"];

function monthTitle(month: string): string {
  return `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`;
}

export default function PeriodPicker({ from, to, todayYmd, onConfirm }: Props) {
  const todayMonth = todayYmd.slice(0, 7);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<PickerTab>("custom");
  const [draft, setDraft] = useState<Draft>({ from, to });
  // 오른쪽 달. 왼쪽은 그 앞 달이다.
  const [rightMonth, setRightMonth] = useState(todayMonth);

  function openPicker() {
    // 열 때마다 지금 기간에서 시작한다. 취소하면 이 초안은 버린다.
    setDraft({ from, to });
    setTab("custom");
    setRightMonth(todayMonth);
    setOpen(true);
  }

  function selectTab(next: PickerTab) {
    setTab(next);
    if (next === "today" || next === "last7") {
      const range = presetRange(next, todayYmd);
      setDraft(range);
      setRightMonth(range.to.slice(0, 7));
    }
  }

  function pickDay(ymd: string) {
    setTab("custom");
    setDraft((prev) => {
      if (!prev.from || prev.to || ymd < prev.from)
        return { from: ymd, to: null };
      return { from: prev.from, to: ymd };
    });
  }

  function confirm() {
    if (!draft.from || !draft.to) return;
    onConfirm(draft.from, draft.to);
    setOpen(false);
  }

  const canConfirm = Boolean(draft.from && draft.to);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        onClick={openPicker}
        aria-label={`기간 선택, ${from} ~ ${to}`}
      >
        <CalendarDays aria-hidden="true" />
        {from} ~ {to}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContentBox className="sm:max-w-[42rem]">
          <DialogHeader>
            <DialogTitle>기간 선택</DialogTitle>
            <DialogDescription className="sr-only">
              조회할 기간의 시작일과 종료일을 고릅니다.
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={tab}
            onValueChange={(value) => selectTab(value as PickerTab)}
          >
            <TabsList
              variant="line"
              className="w-full justify-start border-b border-border"
            >
              <TabsTrigger value="today" className="flex-none px-3">
                오늘
              </TabsTrigger>
              <TabsTrigger value="last7" className="flex-none px-3">
                최근 7일
              </TabsTrigger>
              {/* 최근 30일 기간(REV-01-1#4)은 오늘을 넣을지 정하는 중이라 아직 고를 수 없다. */}
              <TabsTrigger value="last30" disabled className="flex-none px-3">
                최근 30일
              </TabsTrigger>
              <TabsTrigger value="custom" className="flex-none px-3">
                직접설정
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className={cn(!draft.from && "text-muted-foreground")}>
              {draft.from ? formatPickerDate(draft.from) : "시작일"}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ~
            </span>
            <span className={cn(!draft.to && "text-muted-foreground")}>
              {draft.to ? formatPickerDate(draft.to) : "종료일"}
            </span>
            {tab === "custom" && draft.from && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="ml-auto"
                onClick={() => setDraft({ from: null, to: null })}
              >
                다시 선택
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="이전 달"
              onClick={() => setRightMonth((month) => shiftMonth(month, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="다음 달"
              disabled={rightMonth >= todayMonth}
              onClick={() => setRightMonth((month) => shiftMonth(month, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            {[shiftMonth(rightMonth, -1), rightMonth].map((month) => (
              <MonthGrid
                key={month}
                month={month}
                todayYmd={todayYmd}
                draft={draft}
                onPick={pickDay}
              />
            ))}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              취소
            </Button>
            <Button type="button" onClick={confirm} disabled={!canConfirm}>
              확인
            </Button>
          </DialogFooter>
        </DialogContentBox>
      </Dialog>
    </>
  );
}

function MonthGrid({ month, todayYmd, draft, onPick }: MonthGridProps) {
  const weeks = monthWeeks(month);
  // 1일 앞의 빈 칸 수. 1일 버튼을 그만큼 밀어 요일 칸에 맞춘다.
  const leading = weeks[0]?.filter((cell) => cell === null).length ?? 0;
  const days = weeks.flat().filter((cell): cell is string => cell !== null);
  return (
    <div>
      <p className="mb-2 text-center text-sm font-semibold">
        {monthTitle(month)}
      </p>
      <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
        {WEEKDAY_HEADS.map((head) => (
          <span key={head} className="py-1 text-xs text-muted-foreground">
            {head}
          </span>
        ))}
        {days.map((ymd, index) => {
          const isEnd = ymd === draft.from || ymd === draft.to;
          const inRange = Boolean(
            draft.from && draft.to && ymd > draft.from && ymd < draft.to,
          );
          const isToday = ymd === todayYmd;
          return (
            <button
              key={ymd}
              type="button"
              aria-label={dayLabel(ymd)}
              aria-pressed={isEnd}
              aria-current={isToday ? "date" : undefined}
              data-in-range={inRange || undefined}
              disabled={ymd > todayYmd}
              onClick={() => onPick(ymd)}
              style={index === 0 ? { gridColumnStart: leading + 1 } : undefined}
              className={cn(
                "h-9 rounded-md tabular-nums hover:bg-muted disabled:pointer-events-none disabled:text-muted-foreground/40",
                inRange && "rounded-none bg-primary/10",
                isEnd && "bg-primary text-primary-foreground hover:bg-primary",
                isToday &&
                  !isEnd &&
                  "font-semibold text-primary ring-1 ring-primary ring-inset",
              )}
            >
              {Number(ymd.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
