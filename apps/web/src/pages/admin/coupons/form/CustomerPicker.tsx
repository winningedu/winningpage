import { useState } from "react";
import { useLoadErrorToast, useUserSearch } from "@/pages/admin/coupons/api";
import { customerLine, TARGET_SEARCH_TEXT } from "@/pages/admin/coupons/copy";
import TargetChip from "@/pages/admin/coupons/form/TargetChip";
import TargetSearch from "@/pages/admin/coupons/form/TargetSearch";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 특정 고객(CPN-02-1#2). 한 명만 고른다.
export default function CustomerPicker({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const [term, setTerm] = useState("");
  const [q, setQ] = useState("");
  const search = useUserSearch(q || null);
  useLoadErrorToast(search.error);
  const found = search.data?.items ?? [];
  const picked = form.target_customer;

  function pick(id: string) {
    const customer = found.find((item) => item.id === id);
    if (!customer) return;
    patch({ target_customer: customer });
    setTerm("");
  }

  return (
    <div className="flex flex-col gap-2">
      {picked && (
        <ul aria-label={TARGET_SEARCH_TEXT.pickedCustomer} className="flex">
          <TargetChip
            line={customerLine(picked)}
            onRemove={() => patch({ target_customer: null })}
          />
        </ul>
      )}
      <TargetSearch
        label={TARGET_SEARCH_TEXT.customer}
        error={errors.target_customer}
        term={term}
        onTermChange={setTerm}
        onSearch={setQ}
        options={found.map((customer) => ({
          id: customer.id,
          line: customerLine(customer),
        }))}
        onPick={pick}
      />
    </div>
  );
}
