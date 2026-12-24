import { Button } from "@/components/ui/button";
import { leaveStudentEntry } from "@/lib/premium-entry/actions";
import { currentEntry } from "@/lib/premium-entry/state";

/** 학생 계정 진입 표시줄. 세 서비스의 레이아웃만 쓰고, 진입이 아니면 아무것도 그리지 않는다. */
export default function EntryStrip() {
  const entry = currentEntry();
  if (!entry) return null;

  return (
    <section
      aria-label="학생 계정 진입"
      className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-muted px-4 py-3 text-sm md:px-12"
    >
      <p>
        <b>{entry.studentName}</b> 학생 계정으로 진행 중
      </p>
      {/* 학생 바꾸기도 진입을 끝내고 담당 학생 목록으로 간다. */}
      {["학생 바꾸기", "학생 계정에서 나가기"].map((label) => (
        <Button
          key={label}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void leaveStudentEntry()}
        >
          {label}
        </Button>
      ))}
    </section>
  );
}
