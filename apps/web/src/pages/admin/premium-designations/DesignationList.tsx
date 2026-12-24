import { formatDateTimeDotted } from "@winning/core/time/format.js";
import {
  DEFAULT_PAGE_SIZE,
  parsePage,
} from "@winning/shared/common/pagination.js";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import Pager from "@/components/Pager";
import { useDesignationList } from "@/pages/admin/premium-designations/api";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";

const HEADERS = ["학생", "프리미엄 기관", "기간", "시간대", "상태"];

export default function DesignationList() {
  const [params, setParams] = useSearchParams();
  const page = parsePage(params.get("page"));
  const { data, error, isPlaceholderData } = useDesignationList(page);
  // 앞 쪽의 자리 값으로는 판정하지 않는다(빈 쪽에서 옮긴 직후 다시 1쪽으로 튕긴다).
  const beyondRange =
    !isPlaceholderData && data?.items.length === 0 && data.total > 0;

  useEffect(() => {
    if (beyondRange && page > 1) setParams({}, { replace: true });
  }, [beyondRange, page, setParams]);

  return (
    <section>
      <AdminPageHeader title="프리미엄 회원 지정" />
      {error ? <p role="alert">지정 목록을 불러오지 못했습니다.</p> : null}
      <AdminTableFrame label="지정 목록">
        <thead>
          <tr>
            {HEADERS.map((header) => (
              <th key={header} className="p-2 text-left">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data?.items.map((row) => (
            <tr key={row.id} className="border-t">
              <td className="p-2">
                <Link
                  className="font-medium underline"
                  to={`${PREMIUM_DESIGNATIONS_PATH}/${row.id}`}
                >
                  {row.studentName ?? "이름 없음"}
                </Link>
              </td>
              <td className="p-2">{row.tenantName}</td>
              <td className="p-2">
                {row.startDate} ~ {row.endDate}
              </td>
              <td className="p-2">{row.timeZone}</td>
              <td className="p-2">
                <p>
                  {row.releasedAt
                    ? `해제 ${formatDateTimeDotted(row.releasedAt)}`
                    : "지정 중"}
                </p>
                {row.needsCleanup ? (
                  <p className="text-destructive">
                    <strong>소속 정리 필요</strong>
                    {row.restoreReason ? (
                      <span className="block">{row.restoreReason}</span>
                    ) : null}
                  </p>
                ) : null}
                {row.classNeeded ? (
                  <p className="text-destructive">
                    <strong>반 배정 필요</strong>
                  </p>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </AdminTableFrame>
      <Pager
        page={page}
        totalPages={Math.ceil((data?.total ?? 0) / DEFAULT_PAGE_SIZE)}
        onPageChange={(next) =>
          setParams(next === 1 ? {} : { page: String(next) })
        }
      />
    </section>
  );
}
