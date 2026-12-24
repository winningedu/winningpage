import { formatDateTimeDotted } from "@winning/core/time/format.js";
import type { DesignationList } from "@winning/shared/premium/designation.js";

export default function StatusFlags({
  row,
}: {
  row: DesignationList["items"][number];
}) {
  return (
    <>
      <p>
        {row.releasedAt
          ? `해제 ${formatDateTimeDotted(row.releasedAt)}`
          : "지정 중"}
      </p>
      {row.needsCleanup ? (
        <div className="text-destructive">
          <p className="font-bold">소속 정리 필요</p>
          {row.restoreReason ? <p>{row.restoreReason}</p> : null}
        </div>
      ) : null}
      {row.classNeeded ? (
        <p className="font-bold text-destructive">반 배정 필요</p>
      ) : null}
    </>
  );
}
