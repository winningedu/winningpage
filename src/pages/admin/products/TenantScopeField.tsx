import { Combobox } from "@base-ui/react/combobox";
import { useTenantOptions } from "@/pages/admin/products/api";

function TenantCombobox() {
  const tenants = useTenantOptions();

  return (
    <Combobox.Root items={tenants.data?.items ?? []}>
      <Combobox.Input
        aria-label="소속"
        placeholder="등록된 소속 기업명이나 코드를 입력하세요"
        className="h-8 w-full rounded-lg border border-input px-2.5 text-sm"
      />
    </Combobox.Root>
  );
}

// 노출 범위(PRD-02#5, PRD-02#6). 기본은 전체 노출이고 커스텀하기로 소속 하나를 고른다.
export default function TenantScopeField({
  custom,
  onCustomChange,
}: {
  custom: boolean;
  onCustomChange: (custom: boolean) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">노출 범위</legend>
      <p className="text-sm">{custom ? "소속 회원 전용" : "전체 노출"}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={custom}
          onChange={(event) => onCustomChange(event.target.checked)}
        />
        커스텀하기
      </label>
      {custom && <TenantCombobox />}
    </fieldset>
  );
}
