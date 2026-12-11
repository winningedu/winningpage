import { XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useGroupSearch, useLoadErrorToast } from "@/pages/admin/coupons/api";
import { groupLine, TARGET_SEARCH_TEXT } from "@/pages/admin/coupons/copy";
import TargetSearch from "@/pages/admin/coupons/form/TargetSearch";
import type { CouponSectionProps } from "@/pages/admin/coupons/types";

// 특정 그룹(CPN-02-1#1). 소속을 여러 곳 골라 칩으로 붙인다.
export default function GroupPicker({
  errors,
  form,
  patch,
}: CouponSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState("");
  const [q, setQ] = useState("");
  const search = useGroupSearch(q);
  useLoadErrorToast(search.error);
  const picked = form.target_groups;
  const found = (search.data?.items ?? []).filter(
    (group) => !picked.some((p) => p.id === group.id),
  );

  function pick(id: string) {
    const group = found.find((item) => item.id === id);
    if (!group) return;
    patch({ target_groups: [...picked, group] });
    setTerm("");
  }

  return (
    <div className="flex flex-col gap-2">
      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <ul
            aria-label={TARGET_SEARCH_TEXT.picked}
            className="flex flex-wrap gap-2"
          >
            {picked.map((group) => (
              <li
                key={group.id}
                className="flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-sm"
              >
                {groupLine(group)}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`${groupLine(group)} 빼기`}
                  onClick={() =>
                    patch({
                      target_groups: picked.filter((p) => p.id !== group.id),
                    })
                  }
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            aria-label={TARGET_SEARCH_TEXT.more}
            onClick={() => inputRef.current?.focus()}
          >
            +
          </Button>
        </div>
      )}
      <TargetSearch
        label={TARGET_SEARCH_TEXT.group}
        error={errors.target_groups}
        inputRef={inputRef}
        term={term}
        onTermChange={setTerm}
        onSearch={setQ}
        options={found.map((group) => ({
          id: group.id,
          line: groupLine(group),
        }))}
        onPick={pick}
      />
    </div>
  );
}
