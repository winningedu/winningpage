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
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { classifyMember } from "@/lib/memberAccess";
import { useMyChildren, useMyProfile } from "@/lib/mypage/hooks";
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

function Library({
  studentId,
  canRequest,
}: {
  studentId: string;
  canRequest: boolean;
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

  // 볼 수 없게 된 것은 받은 자료가 있어도 바로 감춘다.
  const denied = [summary.error, files.error].find(
    (error) => error instanceof ApiError && error.status === 403,
  );
  if (denied instanceof ApiError) {
    return (
      <h2 className="py-10 text-center text-lg font-bold">{denied.detail}</h2>
    );
  }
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
  const guides = list.filter((file) => file.kind === "안내문");
  return (
    <div className="space-y-4">
      {picker}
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

// 서버는 학부모에게 자녀 id 를 요구한다. 계약 자녀가 아니면 서버가 404 로 답한다.
function ChildLibrary() {
  const [selected, setSelected] = useState<string>();
  const { data, isError } = useMyChildren();
  if (!data) {
    return isError ? (
      <p role="alert">자녀 목록을 불러오지 못했어요.</p>
    ) : (
      <p>불러오는 중이에요</p>
    );
  }
  const children = data.items.filter((row) => row.link_status === "approved");
  const childId = selected ?? children[0]?.student_profile_id;
  if (!childId) return <p>연결된 자녀가 없어요</p>;
  return (
    <>
      {children.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {children.map((child) => (
            <Button
              key={child.student_profile_id}
              type="button"
              size="sm"
              variant={
                child.student_profile_id === childId ? "default" : "outline"
              }
              onClick={() => setSelected(child.student_profile_id)}
            >
              {child.student_name}
            </Button>
          ))}
        </div>
      )}
      <Library key={childId} studentId={childId} canRequest={false} />
    </>
  );
}

export default function Materials() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data: profile, isError } = useMyProfile(!!userId);
  const isParent =
    !!profile &&
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "parent";

  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-180 space-y-4 px-5 py-10">
        <h1 className="text-xl font-bold text-[#0f1e4a]">
          정기 리포트와 옵션 서비스
        </h1>
        {!userId || !profile ? (
          isError ? (
            <p role="alert">정보를 불러오지 못했어요.</p>
          ) : (
            <p>불러오는 중이에요</p>
          )
        ) : isParent ? (
          <ChildLibrary />
        ) : (
          <Library studentId={userId} canRequest />
        )}
      </div>
    </main>
  );
}
