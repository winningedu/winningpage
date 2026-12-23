import type { CouponRow } from "@winning/shared/coupon/contract.js";
import { Button } from "@/components/ui/button";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCouponCodes, useLoadErrorToast } from "@/pages/admin/coupons/api";
import { benefitText, periodLines } from "@/pages/admin/coupons/copy";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { toastSuccess, toastWarning } from "@/pages/admin/shared/adminToast";
import { downloadCsv } from "@/pages/admin/shared/csvExport";
import { useSensitiveActionGate } from "@/pages/admin/shared/SensitiveActionGate";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

const CSV_COLUMNS = [
  { key: "title", label: "쿠폰 이름" },
  { key: "code", label: "코드" },
  { key: "benefit", label: "혜택" },
  { key: "period", label: "사용 기한" },
];

// 무작위 코드 쿠폰이 만든 코드(CPN-05#4). 쿠폰 사용내역 창에 둔다.
export default function CouponCodes({ coupon }: { coupon: CouponRow }) {
  const query = useCouponCodes(coupon.id);
  useLoadErrorToast(query.error);
  // 내려받기는 수정 권한이 있는 관리자만 한다.
  const canEdit = useCanEditSection();
  const { requestAccess, gate } = useSensitiveActionGate();

  if (query.isPending) {
    return (
      <AdminTableSkeleton columns={2} label="쿠폰 코드를 불러오는 중입니다." />
    );
  }

  const codes = query.data?.items ?? [];

  // 사유, 비밀번호 확인, 접근 기록을 거쳐 내려받는다(REV-01#18).
  function exportCodes() {
    if (codes.length === 0) {
      toastWarning("내보낼 표 데이터가 없습니다.");
      return;
    }
    requestAccess({
      action: "download",
      resourceKey: "coupons",
      title: "쿠폰 코드 내보내기",
      description: `쿠폰 코드 ${codes.length.toLocaleString()}건이 CSV로 저장됩니다.`,
      rowCount: codes.length,
      targetId: coupon.id,
      onGranted: () => {
        const benefit = benefitText(coupon);
        const period = periodLines(coupon).join(" ");
        downloadCsv(
          `coupon-codes-${coupon.slug}.csv`,
          codes.map(({ code }) => ({
            title: coupon.title,
            code,
            benefit,
            period,
          })),
          CSV_COLUMNS,
        );
        toastSuccess(
          "CSV 파일이 다운로드되었습니다. (Excel에서 바로 열 수 있습니다)",
        );
      },
    });
  }

  return (
    <div className="mb-6 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="text-sm font-medium text-muted-foreground">
          만든 코드 <span className="text-primary">{codes.length}</span>건
        </div>
        {canEdit && (
          <Button type="button" variant="outline" onClick={exportCodes}>
            내보내기
          </Button>
        )}
      </div>

      <AdminTableFrame label="만든 코드">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="w-14 px-3 py-3 font-semibold">
              번호
            </TableHead>
            <TableHead scope="col" className="px-3 py-3 font-semibold">
              코드
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {codes.map(({ code }, index) => (
            <TableRow key={code}>
              <TableCell className="px-3 py-2">{index + 1}</TableCell>
              <TableCell className="px-3 py-2 font-mono">{code}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </AdminTableFrame>
      {gate}
    </div>
  );
}
