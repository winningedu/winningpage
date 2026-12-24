import {
  DEFAULT_PAGE_SIZE,
  parsePage,
} from "@winning/shared/common/pagination.js";
import { useEffect } from "react";
import { Link, useSearchParams } from "react-router";
import Pager from "@/components/Pager";
import { useDesignationList } from "@/pages/admin/premium-designations/api";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import StatusFlags from "@/pages/admin/premium-designations/StatusFlags";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

const HEADERS = ["학생", "프리미엄 기관", "기간", "시간대", "상태"];

export default function DesignationList() {
  const canEdit = useCanEditSection();
  const [params, setParams] = useSearchParams();
  const page = parsePage(params.get("page"));
  const { data, error, isPending, isPlaceholderData } =
    useDesignationList(page);
  // 앞 쪽의 자리 값으로는 판정하지 않는다(빈 쪽에서 옮긴 직후 다시 1쪽으로 튕긴다).
  const beyondRange =
    !isPlaceholderData && data?.items.length === 0 && data.total > 0;

  useEffect(() => {
    if (beyondRange && page > 1) setParams({}, { replace: true });
  }, [beyondRange, page, setParams]);

  return (
    <section>
      <AdminPageHeader
        title="프리미엄 회원 지정"
        actions={
          canEdit ? (
            <Link to={`${PREMIUM_DESIGNATIONS_PATH}/new`}>새 지정</Link>
          ) : null
        }
      />
      {error ? <p role="alert">지정 목록을 불러오지 못했습니다.</p> : null}
      {isPending ? (
        <AdminTableSkeleton columns={HEADERS.length} />
      ) : (
        <div className={isPlaceholderData ? "opacity-60" : undefined}>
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
                    <StatusFlags row={row} />
                  </td>
                </tr>
              ))}
            </tbody>
          </AdminTableFrame>
        </div>
      )}
      {data?.total === 0 ? <p>지정한 회원이 없습니다.</p> : null}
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
