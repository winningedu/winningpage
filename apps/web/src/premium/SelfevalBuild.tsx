// 학생이 아직 없는 자기평가 리포트를 연 경우. 학생 리포트 화면처럼 한 번만 만들고, 실패해도 자동으로 다시 만들지 않는다.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthProvider";
import { buildReport } from "@/lib/selfeval/api";
import { selfevalReportQuery } from "@/lib/selfeval/queries";

interface SelfevalBuildProps {
  sessionId: string;
  /** 저장본이 생겼다. */
  onBuilt: () => void;
}

const REFETCH_WHILE_BUILDING_MS = 3000;

export default function SelfevalBuild({
  sessionId,
  onBuilt,
}: SelfevalBuildProps) {
  const { userId } = useAuth();
  // 다른 요청이 만드는 중이면 저장본의 상태를 끝날 때까지 읽는다.
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const started = useRef(false);
  const stored = useQuery({
    ...selfevalReportQuery(userId, sessionId),
    enabled: busy && !!userId,
    refetchInterval: (query) =>
      query.state.data?.status === "building"
        ? REFETCH_WHILE_BUILDING_MS
        : false,
  });
  const status = stored.data?.status;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void buildReport(sessionId).then((result) => {
      if (result.kind === "ok") onBuilt();
      else if (result.kind === "error" && result.code === "REPORT_BUSY") {
        setBusy(true);
      } else setFailed(true);
    });
  });
  useEffect(() => {
    if (status === "ready") onBuilt();
  }, [status, onBuilt]);

  if (failed || status === "failed" || stored.isError) {
    return (
      <p role="alert" className="py-10 text-center">
        리포트를 만들지 못했어요. 잠시 뒤 다시 열어 주세요
      </p>
    );
  }
  return (
    <p role="status" className="py-10 text-center">
      리포트를 만드는 중이에요
    </p>
  );
}
