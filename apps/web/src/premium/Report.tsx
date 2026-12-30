// MY서비스의 "보기"가 여는 리포트 화면. 저장 리포트 본문만 보이고 서비스 화면의 옆 메뉴와 편집 동작은 없다.
// 학습진단과 목표관리는 학생 화면을 그대로 쓰고, 나머지 네 서비스가 이 화면이다.

import type { ReportHalf } from "@winning/shared/console/coaching/report.js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_REPORT_NOT_BUILT,
  type PremiumReportView,
  type PremiumReportViewService,
  premiumReportViewServiceSchema,
} from "@winning/shared/premium/reportView.js";
import { type ReactNode, useState } from "react";
import { Link, useParams } from "react-router";
import PdfSaveButton from "@/components/report/PdfSaveButton";
import ReportTabs from "@/components/report/ReportTabs";
import { reportHalves, shownHalf } from "@/components/report/reportHalf";
import ServiceReportBody from "@/components/report/ServiceReportBody";
import type { ApiError } from "@/lib/http/client";
import { useReportPdfSave } from "@/lib/report/useReportPdfSave";
import { SERVICE_NAMES } from "@/lib/serviceNames";
import { cn } from "@/lib/utils";
import { usePremiumReportView } from "@/premium/api";
import { isDenied } from "@/premium/RecordView";
import { ReportPrintCover, reportPdfFileName } from "@/premium/reportPrint";
import SelfevalBuild from "@/premium/SelfevalBuild";
import ViewerGate from "@/premium/ViewerGate";

interface ViewerProps {
  service: PremiumReportViewService;
  id: string;
  /** 학부모가 고른 자녀. 학생 본인은 비운다. */
  parentOfId?: string | undefined;
}

interface FrameProps {
  title: string;
  parentOfId: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
}

const NOT_FOUND = "리포트를 찾을 수 없어요";
const NO_CONSENT = "학습 기록은 학생의 선택 동의가 있을 때 볼 수 있어요";
const NOT_BUILT_FOR_PARENT =
  "아직 리포트가 준비되지 않았어요. 학생이 MY서비스에서 리포트를 한 번 열면 볼 수 있어요";

function deniedMessage(error: ApiError, parentOfId: string | undefined) {
  if (error.status === 403) {
    return error.code === PROBLEM_CODE.FORBIDDEN ? NO_CONSENT : error.detail;
  }
  return parentOfId && error.code === PREMIUM_REPORT_NOT_BUILT
    ? NOT_BUILT_FOR_PARENT
    : NOT_FOUND;
}

function Message({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center font-bold break-keep">{children}</p>;
}

function Frame({ title, parentOfId, actions, children }: FrameProps) {
  return (
    <div className="space-y-4">
      <Link
        to={parentOfId ? `/premium/my?studentId=${parentOfId}` : "/premium/my"}
        className="text-sm font-semibold text-[#0f1e4a] underline"
      >
        MY서비스로
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold break-keep text-[#0f1e4a]">{title}</h1>
        {actions}
      </div>
      {children}
    </div>
  );
}

function Document({
  data,
  parentOfId,
}: {
  data: PremiumReportView;
  parentOfId: string | undefined;
}) {
  const [chosen, setChosen] = useState<ReportHalf | null>(null);
  const halves = reportHalves(data);
  const half = shownHalf(halves, chosen);
  const tabbed = halves?.design && halves.result;
  const pdf = useReportPdfSave(reportPdfFileName({ data, half }), data.service);

  return (
    <Frame
      title={data.title}
      parentOfId={parentOfId}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {tabbed && (
            <ReportTabs
              active={half}
              hasDesign
              hasResult
              onChange={setChosen}
            />
          )}
          <PdfSaveButton onClick={pdf.save} isPreparing={pdf.isPreparing} />
        </div>
      }
    >
      <div
        {...(tabbed && {
          role: "tabpanel",
          id: "report-panel",
          "aria-labelledby": `report-tab-${half}`,
        })}
        // 설계된 문서는 좁으면 안에서 가로로 민다. 종이 바탕이 없는 수행평가는 흰 카드에 담는다.
        className={cn(
          "w-full min-w-0 overflow-x-auto",
          data.service === "performance" &&
            "rounded-2xl bg-white p-5 shadow-sm md:p-10",
        )}
      >
        <div ref={pdf.contentRef} className="flex flex-col gap-5">
          <ReportPrintCover data={data} half={half} />
          <ServiceReportBody
            data={data}
            half={half}
            studentName={data.studentName}
            parentView={parentOfId !== undefined}
          />
        </div>
      </div>
    </Frame>
  );
}

function Viewer({ service, id, parentOfId }: ViewerProps) {
  const { data, error, refetch } = usePremiumReportView(
    service,
    id,
    parentOfId,
  );
  // 볼 수 없게 된 것은 받은 자료가 있어도 바로 감춘다.
  if (data && !isDenied(error)) {
    return <Document data={data} parentOfId={parentOfId} />;
  }
  const name = SERVICE_NAMES.find(([key]) => key === service)?.[1];
  return (
    <Frame title={`${name} 리포트`} parentOfId={parentOfId}>
      {!parentOfId &&
      isDenied(error) &&
      error.code === PREMIUM_REPORT_NOT_BUILT ? (
        <SelfevalBuild sessionId={id} onBuilt={refetch} />
      ) : isDenied(error) ? (
        <Message>{deniedMessage(error, parentOfId)}</Message>
      ) : error ? (
        <p role="alert" className="py-10 text-center">
          리포트를 불러오지 못했어요.
        </p>
      ) : (
        <p className="py-10 text-center">불러오는 중이에요</p>
      )}
    </Frame>
  );
}

export default function Report() {
  const params = useParams();
  const service = premiumReportViewServiceSchema.safeParse(params.service);
  const id = params.id;
  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      {/* 72rem 에서 px-4 를 뺀 내용 폭이 학습진단 문서와 같은 70rem 이다. */}
      <div className="mx-auto w-full max-w-288 space-y-4 px-4 py-8">
        {service.success && id ? (
          <ViewerGate
            own={() => <Viewer service={service.data} id={id} />}
            child={(childId) => (
              <Viewer
                key={childId}
                service={service.data}
                id={id}
                parentOfId={childId}
              />
            )}
          />
        ) : (
          <Message>{NOT_FOUND}</Message>
        )}
      </div>
    </main>
  );
}
