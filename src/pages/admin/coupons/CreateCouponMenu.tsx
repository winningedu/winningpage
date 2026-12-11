import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { COUPON_KINDS } from "@/pages/admin/coupons/copy";
import {
  COUPONS_PATH,
  NEW_AUTO_PATH,
  NEW_DESIGNATED_PATH,
  openInNewWindow,
} from "@/pages/admin/coupons/paths";

// "쿠폰 등록" 버튼. 누르면 쿠폰 종류를 고르는 목록이 열린다(CPN-01#4).
export default function CreateCouponMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  // 코드 발행 쿠폰 등록 화면이 아직 없어 지금의 등록 폼으로 보낸다.
  function choose(kind: (typeof COUPON_KINDS)[number]) {
    setOpen(false);
    if (kind === "지정 발행 쿠폰") openInNewWindow(NEW_DESIGNATED_PATH);
    else if (kind === "자동발급 쿠폰") openInNewWindow(NEW_AUTO_PATH);
    else navigate(`${COUPONS_PATH}/new`);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button size="lg" className="font-semibold" />}>
        <Plus size={14} />
        쿠폰 등록
        <ChevronDown size={14} />
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" className="flex flex-col gap-1">
        {COUPON_KINDS.map((kind) => (
          <Button
            key={kind}
            variant="ghost"
            className="justify-start"
            onClick={() => choose(kind)}
          >
            {kind}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
