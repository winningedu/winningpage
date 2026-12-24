// 학생과 계약 학부모의 MY서비스(MY-001, MY-003, MY-004). 상태, 리포트, 남은 날수는 서버가 준 값을 그대로 쓴다.

import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import type { PremiumMyServices } from "@winning/shared/premium/myServices.js";
import type { ServiceProgress } from "@winning/shared/premium/serviceProgress.js";
import { Link } from "react-router";
import { ddayLabel } from "@/components/premium-overview/ddayLabel";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";
import { SERVICE_NAMES } from "@/lib/serviceNames";
import { usePremiumMyServices, useRequestConsult } from "@/premium/api";
import ByChild from "@/premium/ByChild";
import RecordView from "@/premium/RecordView";
import { reportPath } from "@/premium/reportPath";

const CARD_CLASS = "rounded-[1.25rem] bg-white p-5 shadow-sm";

const DESIGN: Record<ServiceProgress, string> = {
  not_started: "작성 전",
  in_progress: "완료",
  done: "완료",
};
const EVALUATION: Record<ServiceProgress, string> = {
  not_started: "대기",
  in_progress: "진행 중",
  done: "완료",
};

function Renewal({ sentBefore }: { sentBefore: boolean | undefined }) {
  const { mutate, isPending, error, isSuccess } = useRequestConsult();
  // 처리 전인 요청이 이미 있다는 거절은 보낸 뒤와 같은 상태다.
  const sent =
    sentBefore ||
    isSuccess ||
    (error instanceof ApiError &&
      error.code === PREMIUM_ACCESS_CODE.CONSULT_ALREADY_SENT);
  if (sent) return <p role="status">재등록 상담 요청을 보냈어요</p>;
  return (
    <>
      <Button type="button" disabled={isPending} onClick={() => mutate()}>
        재등록 상담 신청
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          상담 요청을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요
        </p>
      )}
    </>
  );
}

function ServiceTable({
  progress,
  reports,
  parentOfId,
}: {
  /** 선택 동의 구간이 지금 지정뿐인 학부모에게는 없다. */
  progress: PremiumMyServices["progress"];
  reports: NonNullable<PremiumMyServices["reports"]>;
  parentOfId: string | undefined;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {["서비스", ...(progress ? ["설계", "평가"] : []), "결과리포트"].map(
            (title) => (
              <TableHead key={title}>{title}</TableHead>
            ),
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {SERVICE_NAMES.map(([key, name]) => {
          // 최신순이라 처음 것이 가장 새 리포트다.
          const report = reports.find(({ service }) => service === key);
          const path = report && reportPath(report, parentOfId);
          return (
            <TableRow key={key}>
              <TableHead scope="row">{name}</TableHead>
              {progress && (
                <>
                  <TableCell>{DESIGN[progress[key]]}</TableCell>
                  <TableCell>{EVALUATION[progress[key]]}</TableCell>
                </>
              )}
              <TableCell>
                {!report ? (
                  "준비 중"
                ) : path ? (
                  <Link to={path} className="font-semibold underline">
                    보기
                  </Link>
                ) : (
                  "학생 계정에서 볼 수 있어요"
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Summary({
  records,
  parentOfId,
}: {
  records: PremiumMyServices;
  parentOfId: string | undefined;
}) {
  const { student, period, dday, renewalRequested, progress, reports } =
    records;
  return (
    <div className="space-y-4">
      <p className="text-sm text-[#4b5565]">{student.name} 학생</p>
      {dday !== null && (
        <div className={`${CARD_CLASS} flex flex-wrap items-center gap-3`}>
          <p className="font-semibold text-[#0f1e4a]">
            이용 종료까지 {ddayLabel(dday)} ({period.endDate})
          </p>
          {!parentOfId && <Renewal sentBefore={renewalRequested} />}
        </div>
      )}
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className={CARD_CLASS}>
          <dt className="text-sm text-[#4b5565]">이용 기간</dt>
          <dd className="font-bold">
            {period.startDate} ~ {period.endDate}
          </dd>
        </div>
        {reports && (
          <div className={CARD_CLASS}>
            <dt className="text-sm text-[#4b5565]">결과리포트</dt>
            <dd className="font-bold">
              {new Set(reports.map(({ service }) => service)).size} /{" "}
              {SERVICE_NAMES.length}
            </dd>
          </div>
        )}
      </dl>
      {reports ? (
        <section className={CARD_CLASS}>
          <ServiceTable
            progress={progress}
            reports={reports}
            parentOfId={parentOfId}
          />
        </section>
      ) : (
        <p className={CARD_CLASS}>
          학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요
        </p>
      )}
    </div>
  );
}

/** parentOfId 는 학부모가 고른 자녀. 학생 본인은 비운다. */
function Records({ parentOfId }: { parentOfId?: string }) {
  const { data, error } = usePremiumMyServices(parentOfId);
  return (
    <RecordView
      data={data}
      error={error}
      failMessage="MY서비스를 불러오지 못했어요."
    >
      {(records) => <Summary records={records} parentOfId={parentOfId} />}
    </RecordView>
  );
}

export default function MyServices() {
  const { session } = useAuth();
  const { data: profile, isError } = useMyProfile(!!session?.user.id);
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
          6대 서비스 설계, 평가, 결과리포트
        </h1>
        {!profile ? (
          isError ? (
            <p role="alert">정보를 불러오지 못했어요.</p>
          ) : (
            <p>불러오는 중이에요</p>
          )
        ) : isParent ? (
          <ByChild>
            {(childId) => <Records key={childId} parentOfId={childId} />}
          </ByChild>
        ) : (
          <Records />
        )}
      </div>
    </main>
  );
}
