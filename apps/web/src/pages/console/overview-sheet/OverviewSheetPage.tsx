// 컨설턴트의 학생종합현황표. 학생은 주소의 studentId 가 정한다.

import { useQuery } from "@tanstack/react-query";
import type { ServiceKey } from "@winning/shared/console/students.js";
import type { premiumEntryStartRequestSchema } from "@winning/shared/premium/entry.js";
import { overviewSheetSchema } from "@winning/shared/premium/overview.js";
import { useState } from "react";
import { useSearchParams } from "react-router";
import type { z } from "zod";
import EnterStudentButton from "@/components/premium-entry/EnterStudentButton";
import OverviewSheetView from "@/components/premium-overview/OverviewSheetView";
import { api } from "@/lib/http/client";
import MemoPanel from "@/pages/console/coaching/MemoPanel";
import ServiceWindow from "@/pages/console/coaching/ServiceWindow";
import EmptyMessage from "@/pages/console/EmptyMessage";
import { CONSOLE_BASE } from "@/pages/console/menu";
import PageHeader from "@/pages/console/PageHeader";
import { useConsoleMe } from "@/pages/console/useConsoleMe";

type EntryService = z.input<typeof premiumEntryStartRequestSchema>["service"];

const ENTRY_SERVICES: Partial<Record<ServiceKey, EntryService>> = {
  performance: "수행평가",
  selfeval: "자기평가",
  inquiry: "심화탐구",
};

function StudentSheet({ studentId }: { studentId: string }) {
  const { me } = useConsoleMe();
  const [checking, setChecking] = useState<ServiceKey | null>(null);
  const sheet = useQuery({
    queryKey: ["console", "overview-sheet", studentId],
    queryFn: ({ signal }) =>
      api
        .get("console/students/overview", {
          signal,
          searchParams: { studentId },
        })
        .json(overviewSheetSchema),
    retry: false,
    // 읽을 때마다 열람 감사 로그가 남는다.
    refetchOnWindowFocus: false,
  });

  // 다시 읽기가 실패해도 읽어 둔 표는 남긴다(쓰던 메모가 사라지지 않게).
  if (sheet.isError && !sheet.data) {
    return (
      <EmptyMessage body="종합현황표를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요" />
    );
  }
  if (sheet.isPending) return <EmptyMessage body="불러오는 중" />;
  // 담임 컨설턴트만, 이용이 끝나지 않은 학생에게만. 막는 일의 정본은 서버다.
  const { dday } = sheet.data;
  const canEnter = me.kind === "homeroom" && dday !== null && dday >= 0;
  const renderEntry = (key: ServiceKey) => {
    const service = ENTRY_SERVICES[key];
    return (
      service && <EnterStudentButton studentId={studentId} service={service} />
    );
  };
  return (
    <div className="flex max-w-content flex-col gap-6 px-4 pb-24 md:px-8 lg:flex-row lg:items-start lg:px-12">
      <div className="order-first lg:order-last lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto">
        <MemoPanel studentId={studentId} admin={me.kind !== "homeroom"} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {sheet.isError && (
          <p className="text-app-label text-ink-danger">
            최신 내용을 불러오지 못했어요
          </p>
        )}
        <OverviewSheetView
          sheet={sheet.data}
          onCheckProgress={setChecking}
          renderEntry={canEnter ? renderEntry : undefined}
          materialsHref={
            me.kind === "homeroom" && dday !== null
              ? `${CONSOLE_BASE}/materials?studentId=${studentId}`
              : undefined
          }
        />
      </div>
      {checking && (
        <ServiceWindow
          studentId={studentId}
          service={checking}
          onClose={() => setChecking(null)}
        />
      )}
    </div>
  );
}

export default function OverviewSheetPage() {
  const [params] = useSearchParams();
  const studentId = params.get("studentId");
  return (
    <>
      <PageHeader title="학생종합현황표" />
      {studentId ? (
        <StudentSheet key={studentId} studentId={studentId} />
      ) : (
        <EmptyMessage body="학생 관리에서 학생을 골라 주세요" />
      )}
    </>
  );
}
