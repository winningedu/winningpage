// 학생의 자료함(RPT-001~003). 올리기와 지우기는 없다. 막는 일의 정본은 서버다.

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
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { useRequestOptionConsult } from "@/premium/api";

const BASE = "premium/materials";

const CARD_CLASS = "space-y-2 rounded-[1.25rem] bg-white p-5 shadow-sm";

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

function Library({ studentId }: { studentId: string }) {
  // 비우면 서버가 지금 학년도를 고른다.
  const [schoolYear, setSchoolYear] = useState<number>();
  const url = `${BASE}/summary?studentId=${studentId}`;
  const summary = useMaterialSummary(
    studentId,
    schoolYear === undefined ? url : `${url}&schoolYear=${schoolYear}`,
  );
  const current = useMaterialSummary(studentId, url);
  const files = useMaterials(BASE, studentId);

  if (summary.error || files.error) {
    return <p role="alert">자료를 불러오지 못했어요.</p>;
  }
  if (!summary.data || !files.data) return <p>불러오는 중이에요</p>;

  // 옵션 신청은 지금 학년도의 일이다. 지난 학년도를 볼 때는 버튼을 두지 않는다.
  const isCurrentYear = current.data?.schoolYear === summary.data.schoolYear;
  const list = files.data.items;
  const guides = list.filter((file) => file.kind === "안내문");
  return (
    <div className="space-y-4">
      <SchoolYearPicker
        year={summary.data.schoolYear}
        onChange={setSchoolYear}
      />
      {PREMIUM_ITEMS.map((entry) => {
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
            {entry.kind === "옵션" && !applied && isCurrentYear && (
              <OptionConsult item={entry.item} />
            )}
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
    </div>
  );
}

export default function Materials() {
  const { session } = useAuth();
  const userId = session?.user.id;

  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <h1 className="text-xl font-bold text-[#0f1e4a]">
          정기 리포트와 옵션 서비스
        </h1>
        {userId && <Library studentId={userId} />}
      </div>
    </main>
  );
}
