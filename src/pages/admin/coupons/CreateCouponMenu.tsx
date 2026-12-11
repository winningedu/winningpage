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
import { COUPONS_PATH } from "@/pages/admin/coupons/paths";

// "쿠폰 등록" 버튼. 누르면 쿠폰 종류를 고르는 목록이 열린다(CPN-01#4).
export default function CreateCouponMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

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
            onClick={() => navigate(`${COUPONS_PATH}/new`)}
          >
            {kind}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
