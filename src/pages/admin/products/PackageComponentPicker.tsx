import { useState } from "react";
import type { AdminProduct } from "@/pages/admin/products/api";
import type { ComponentDraft } from "@/pages/admin/products/types";

const PLACEHOLDER = "패키지에 추가할 상품을 추가해주세요.";

// 상품구성 선택(PRD-04-1). 칸을 누르면 칸 아래에 펼쳐지고 고른 상품은 칸에 칩으로 들어간다.
export default function PackageComponentPicker({
  products,
  picked,
  onChange,
}: {
  products: AdminProduct[];
  picked: ComponentDraft[];
  onChange: (next: ComponentDraft[]) => void;
}) {
  const [open, setOpen] = useState(false);

  function toggle(product: AdminProduct, programKey: string) {
    const rest = picked.filter((item) => item.productId !== product.id);
    if (rest.length < picked.length) {
      onChange(rest);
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

  return (
    <div className="flex flex-col gap-2">
      <span id="package-components-label" className="text-sm font-medium">
        상품구성(필수)
      </span>
      <button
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
                {products.find((product) => product.id === item.productId)
                  ?.name ?? item.programKey}
              </span>
            ))
          )}
        </span>
        <span aria-hidden="true">+</span>
      </button>
      {open && (
        <fieldset
          id="package-components-panel"
          className="rounded-lg border border-input p-2.5"
        >
          <legend className="sr-only">상품구성 선택</legend>
          {products.map((product) => {
            const programKey = product.program_key;
            return (
              <label key={product.id} className="flex items-center gap-2 py-1">
                <input
                  type="checkbox"
                  checked={picked.some((item) => item.productId === product.id)}
                  disabled={programKey === null}
                  onChange={() => programKey && toggle(product, programKey)}
                />
                {product.name}
              </label>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}
