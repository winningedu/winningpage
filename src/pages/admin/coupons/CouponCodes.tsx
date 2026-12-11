import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCouponCodes, useLoadErrorToast } from "@/pages/admin/coupons/api";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

// 무작위 코드 쿠폰이 만든 코드(CPN-05#4). 쿠폰 사용내역 창에 둔다.
export default function CouponCodes({ couponId }: { couponId: string }) {
  const query = useCouponCodes(couponId);
  useLoadErrorToast(query.error);

  if (query.isPending) {
    return (
      <AdminTableSkeleton columns={2} label="쿠폰 코드를 불러오는 중입니다." />
    );
  }

  const codes = query.data?.items ?? [];

  return (
    <div className="mb-6 bg-white p-6 shadow-sm">
      <div className="mb-4 text-sm font-bold text-gray-500">
        만든 코드 <span className="text-blue-600">{codes.length}</span>건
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
    </div>
  );
}
