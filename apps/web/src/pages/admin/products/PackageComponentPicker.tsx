import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PROGRAM_KEY_LABELS } from "@/lib/bundleComposition";
import type { AdminProduct } from "@/pages/admin/products/api";
import { FieldError, fieldProps } from "@/pages/admin/products/commonFields";
import { componentFieldId } from "@/pages/admin/products/packageValues";
import type { ComponentDraft } from "@/pages/admin/products/types";

type DraftField = (typeof FIELDS)[number]["key"];

interface PackageComponentPickerProps {
  products: AdminProduct[];
  picked: ComponentDraft[];
  errors: Record<string, string>;
  onChange: (next: ComponentDraft[]) => void;
}

const PLACEHOLDER = "패키지에 추가할 상품을 추가해주세요.";

// 구성마다 넣는 칸. 값은 고른 상품에서 가져오지 않고 관리자가 넣는다.
const FIELDS = [
  { key: "months", label: "이용기간(개월)", min: 1 },
  { key: "quota", label: "횟수", min: 1 },
  { key: "listPrice", label: "개별 정가(원) (필수)", min: 0 },
] as const;

// 상품구성 선택(PRD-04-1). 칸을 누르면 칸 아래에 펼쳐지고 고른 상품은 칸에 칩으로 들어간다.
export default function PackageComponentPicker({
  products,
  picked,
  errors,
  onChange,
}: PackageComponentPickerProps) {
  const [open, setOpen] = useState(false);

  function toggle(product: AdminProduct, programKey: string) {
    const rest = picked.filter((item) => item.productId !== product.id);
    if (rest.length < picked.length) {
      onChange(rest);
      return;
    }
    // 구성 상품이 정해지지 않은 옛 구성은 넣은 값을 둔 채 고른 상품을 잇는다.
    if (picked.some((item) => item.programKey === programKey)) {
      onChange(
        picked.map((item) =>
          item.programKey === programKey
            ? { ...item, productId: product.id }
            : item,
        ),
      );
      return;
    }
    onChange([
      ...picked,
      {
        programKey,
        productId: product.id,
        months: "",
        quota: "",
        listPrice: "",
      },
    ]);
  }

  const nameOf = (item: ComponentDraft) =>
    products.find((product) => product.id === item.productId)?.name ??
    PROGRAM_KEY_LABELS[item.programKey] ??
    item.programKey;

  function edit(programKey: string, key: DraftField, value: string) {
    onChange(
      picked.map((item) =>
        item.programKey === programKey ? { ...item, [key]: value } : item,
      ),
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <span id="package-components-label" className="text-sm font-medium">
        상품구성(필수)
      </span>
      <button
        {...fieldProps("package-components", errors["package-components"])}
        type="button"
        aria-labelledby="package-components-label package-components-value"
        aria-expanded={open}
        aria-controls="package-components-panel"
        className="flex items-center justify-between gap-2 rounded-lg border border-input px-2.5 py-1.5 text-left text-sm disabled:opacity-50"
        onClick={() => setOpen(!open)}
      >
        <span id="package-components-value" className="flex flex-wrap gap-1">
          {picked.length === 0 ? (
            <span className="text-gray-500">{PLACEHOLDER}</span>
          ) : (
            picked.map((item) => (
              <span
                key={item.programKey}
                data-chip=""
                className="rounded bg-gray-100 px-2 py-0.5"
              >
                {nameOf(item)}
              </span>
            ))
          )}
        </span>
        <span aria-hidden="true">+</span>
      </button>
      <FieldError
        id="package-components"
        message={errors["package-components"]}
      />
      {open && (
        <fieldset
          id="package-components-panel"
          className="rounded-lg border border-input p-2.5"
        >
          <legend className="sr-only">상품구성 선택</legend>
          {products.map((product) => {
            const programKey = product.program_key;
            const checked = picked.some(
              (item) => item.productId === product.id,
            );
            // 한 패키지에 같은 서비스는 한 번만 넣는다(PRD-04#5).
            const taken = picked.some(
              (item) =>
                item.programKey === programKey && item.productId !== null,
            );
            return (
              <label
                key={product.id}
                className="flex min-h-6 items-center gap-2 py-1"
              >
                <input
                  type="checkbox"
                  className="size-4"
                  checked={checked}
                  disabled={programKey === null || (taken && !checked)}
                  onChange={() => programKey && toggle(product, programKey)}
                />
                {product.name}
              </label>
            );
          })}
        </fieldset>
      )}
      {picked.map((item) => (
        <fieldset
          key={item.programKey}
          className="flex flex-col gap-2 rounded-lg border border-input p-2.5"
        >
          <legend className="px-1 text-sm font-medium">{nameOf(item)}</legend>
          <p className="text-sm text-gray-500">
            서비스: {PROGRAM_KEY_LABELS[item.programKey] ?? item.programKey}
          </p>
          {FIELDS.map(({ key, label, min }) => {
            const id = componentFieldId(item.programKey, key);
            return (
              <div key={key} className="flex flex-wrap items-center gap-2">
                <Label htmlFor={id} className="w-36">
                  {label}
                </Label>
                <Input
                  {...fieldProps(id, errors[id])}
                  type="number"
                  min={min}
                  step={1}
                  className="w-32"
                  value={item[key]}
                  onChange={(event) =>
                    edit(item.programKey, key, event.target.value)
                  }
                />
                <FieldError id={id} message={errors[id]} />
              </div>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
