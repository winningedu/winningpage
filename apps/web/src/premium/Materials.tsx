// 학생과 계약 학부모의 자료함(RPT-001~003, RPT-005). 올리기와 지우기는 없다. 막는 일의 정본은 서버다.

import { formatDate } from "@winning/core/time/format.js";
import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { useState } from "react";
import {
  useMaterialSummary,
  useMaterials,
} from "@/components/premium-materials/api";
import { errorText } from "@/components/premium-materials/errorText";
import FileList from "@/components/premium-materials/FileList";
import SchoolYearPicker from "@/components/premium-materials/SchoolYearPicker";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/http/client";
import { useRequestOptionConsult } from "@/premium/api";
import { Denied, isDenied } from "@/premium/RecordView";
import ViewerGate from "@/premium/ViewerGate";

interface MaterialsProps {
  /** 없으면 모든 항목을 두는 자료함이다. */
  view?: "library" | "regular" | "options";
}

const BASE = "premium/materials";

const CARD_CLASS = "space-y-2 rounded-[1.25rem] bg-white p-5 shadow-sm";

const VIEWS = {
  library: {
    title: "정기 리포트와 옵션 서비스",
    items: PREMIUM_ITEMS,
    guides: true,
  },
  // 자료함에만 두는 항목은 뺀다.
  regular: {
    title: "정기 리포트",
    items: PREMIUM_ITEMS.filter(
      (entry) => entry.kind === "정기" && !entry.libraryOnly,
    ),
    guides: true,
  },
  // 학교 안내문은 정기 리포트 화면에 있다.
  options: {
    title: "옵션 서비스",
    items: PREMIUM_ITEMS.filter((entry) => entry.kind === "옵션"),
    guides: false,
  },
};

function OptionConsult({ item }: { item: string }) {
  const { mutate, isPending, error, isSuccess } = useRequestOptionConsult();
  // 처리 전인 요청이 이미 있다는 거절은 보낸 뒤와 같은 상태다.
  const sent =
    isSuccess ||
    (error instanceof ApiError &&
      error.code === PREMIUM_ACCESS_CODE.CONSULT_ALREADY_SENT);
  if (sent) return <p role="status">상담 요청을 보냈어요</p>;
  return (
    <>
      <Button type="button" disabled={isPending} onClick={() => mutate(item)}>
        신청 상담 요청
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {errorText(error, "상담 요청을 보내지 못했어요.")}
        </p>
      )}
    </>
  );
}

function Library({
  studentId,
  canRequest,
  view,
}: {
  studentId: string;
  canRequest: boolean;
  view: keyof typeof VIEWS;
}) {
  // 비우면 서버가 지금 학년도를 고른다.
  const [schoolYear, setSchoolYear] = useState<number>();
  const url = `${BASE}/summary?studentId=${studentId}`;
  const summary = useMaterialSummary(
    studentId,
    schoolYear === undefined ? url : `${url}&schoolYear=${schoolYear}`,
  );
  const current = useMaterialSummary(studentId, url);
  const files = useMaterials(BASE, studentId);

  const denied = [summary.error, files.error].find(isDenied);
  if (denied) return <Denied error={denied} />;
  // 그 밖의 재조회 실패는 받은 것을 그대로 두고, 받지 못한 자리에만 알린다.
  const error = summary.error ?? files.error;
  const pending = error ? (
    <p role="alert">{errorText(error, "자료를 불러오지 못했어요.")}</p>
  ) : (
    <p>불러오는 중이에요</p>
  );
  const year = summary.data?.schoolYear ?? schoolYear;
  if (year === undefined || !files.data) return pending;
  const picker = <SchoolYearPicker year={year} onChange={setSchoolYear} />;
  if (!summary.data) {
    return (
      <div className="space-y-4">
        {picker}
        {pending}
      </div>
    );
  }

  // 옵션 신청은 지금 학년도의 일이다. 지난 학년도를 볼 때는 버튼을 두지 않는다.
  const isCurrentYear = current.data?.schoolYear === summary.data.schoolYear;
  const list = files.data.items;
  const { items, guides: showGuides } = VIEWS[view];
  const guides = list.filter((file) => file.kind === "안내문");
  return (
    <div className="space-y-4">
      {picker}
      {items.map((entry) => {
        const rounds =
          summary.data.items.find((row) => row.item === entry.item)?.rounds ??
          [];
        const applied = rounds.some((round) => round.status === "등록");
        return (
          <section
            key={entry.item}
            aria-label={entry.name}
            className={CARD_CLASS}
          >
            <h2 className="font-bold text-[#0f1e4a]">{entry.name}</h2>
            {entry.kind === "옵션" && <p>{applied ? "신청함" : "신청 전"}</p>}
            {entry.kind === "옵션" &&
              !applied &&
              canRequest &&
              isCurrentYear && <OptionConsult item={entry.item} />}
            {rounds.map((round) => (
              <div key={round.round} className="space-y-1">
                <p className="font-medium">{entry.rounds[round.round - 1]}</p>
                <p className="text-sm text-[#4b5565]">
                  {round.lastUploadedAt
                    ? `자료 ${round.materialCount}개, 최근 ${formatDate(round.lastUploadedAt)}`
                    : "준비 중"}
                </p>
                <FileList
                  base={BASE}
                  studentId={studentId}
                  files={list.filter(
                    (file) =>
                      round.roundId !== null && file.roundId === round.roundId,
                  )}
                  canEdit={false}
                />
              </div>
            ))}
          </section>
        );
      })}
      {showGuides && (
        <section aria-label="학교 안내문" className={CARD_CLASS}>
          <h2 className="font-bold text-[#0f1e4a]">학교 안내문</h2>
          {guides.length === 0 && <p>준비 중</p>}
          <FileList
            base={BASE}
            studentId={studentId}
            files={guides}
            canEdit={false}
          />
        </section>
      )}
    </div>
  );
}

export default function Materials({ view = "library" }: MaterialsProps) {
  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <h1 className="text-xl font-bold text-[#0f1e4a]">
          {VIEWS[view].title}
        </h1>
        <ViewerGate
          own={(userId) => (
            <Library studentId={userId} view={view} canRequest />
          )}
          child={(childId) => (
            <Library
              key={childId}
              studentId={childId}
              view={view}
              canRequest={false}
            />
          )}
        />
      </div>
    </main>
  );
}
