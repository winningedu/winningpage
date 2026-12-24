import { Combobox } from "@base-ui/react/combobox";
import {
  type TenantOption,
  useTenantOptions,
} from "@/pages/admin/products/api";
import { FieldError, fieldProps } from "@/pages/admin/products/commonFields";
import { tenantLabel } from "@/pages/admin/products/display";

interface TenantScopeFieldProps {
  id: string;
  custom: boolean;
  tenantId: string | null;
  error: string | undefined;
  onCustomChange: (custom: boolean) => void;
  onTenantChange: (tenantId: string | null) => void;
}

const labelOf = tenantLabel;

// 목록 자동완성 콤보박스. 고른 소속은 칩 하나이고 다른 소속을 고르면 바뀐다.
function TenantCombobox({
  id,
  tenantId,
  error,
  onTenantChange,
}: Pick<
  TenantScopeFieldProps,
  "id" | "tenantId" | "error" | "onTenantChange"
>) {
  const tenants = useTenantOptions();
  const items = tenants.data?.items ?? [];
  const selected = items.filter((tenant) => tenant.id === tenantId);

  return (
    <Combobox.Root
      items={items}
      multiple
      value={selected}
      itemToStringLabel={labelOf}
      isItemEqualToValue={(item, value) => item.id === value.id}
      onValueChange={(next) => onTenantChange(next.at(-1)?.id ?? null)}
    >
      <Combobox.InputGroup>
        <Combobox.Chips className="flex flex-wrap items-center gap-1 rounded-lg border border-input px-2.5 py-1">
          {selected.map((tenant) => (
            <Combobox.Chip
              key={tenant.id}
              className="flex items-center gap-1 rounded bg-gray-100 px-2 py-0.5 text-sm"
            >
              <span data-tenant-chip="">{labelOf(tenant)}</span>
              <Combobox.ChipRemove aria-label={`${labelOf(tenant)} 지우기`}>
                <span aria-hidden="true">x</span>
              </Combobox.ChipRemove>
            </Combobox.Chip>
          ))}
          <Combobox.Input
            {...fieldProps(id, error)}
            aria-label="소속"
            placeholder={
              selected.length === 0
                ? "등록된 소속 기업명이나 코드를 입력하세요"
                : ""
            }
            className="h-6 min-w-40 flex-1 text-sm outline-none"
          />
        </Combobox.Chips>
      </Combobox.InputGroup>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="z-50">
          <Combobox.Popup className="max-h-60 w-(--anchor-width) overflow-y-auto rounded-lg border border-input bg-white py-1 text-sm shadow-md">
            <Combobox.Empty>
              <p className="px-2.5 py-1 text-gray-500">
                일치하는 소속이 없습니다.
              </p>
            </Combobox.Empty>
            <Combobox.List>
              {(tenant: TenantOption) => (
                <Combobox.Item
                  key={tenant.id}
                  value={tenant}
                  className="cursor-default px-2.5 py-1 data-highlighted:bg-gray-100"
                >
                  {labelOf(tenant)}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

// 노출 범위(PRD-02#5, PRD-02#6). 기본은 전체 노출이고 커스텀하기로 소속 하나를 고른다.
export default function TenantScopeField({
  id,
  custom,
  tenantId,
  error,
  onCustomChange,
  onTenantChange,
}: TenantScopeFieldProps) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">노출 범위</legend>
      <p className="text-sm">{custom ? "소속 회원 전용" : "전체 노출"}</p>
      <label className="flex min-h-6 items-center gap-2 py-1 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={custom}
          onChange={(event) => onCustomChange(event.target.checked)}
        />
        커스텀하기
      </label>
      {custom && (
        <>
          <TenantCombobox
            id={id}
            tenantId={tenantId}
            error={error}
            onTenantChange={onTenantChange}
          />
          <FieldError id={id} message={error} />
        </>
      )}
    </fieldset>
  );
}
