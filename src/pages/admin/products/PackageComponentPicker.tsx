import { useState } from "react";
import type { AdminProduct } from "@/pages/admin/products/api";

const PLACEHOLDER = "패키지에 추가할 상품을 추가해주세요.";

// 상품구성 선택(PRD-04-1). 칸을 누르면 칸 아래에 펼쳐진다.
export default function PackageComponentPicker({
  products,
}: {
  products: AdminProduct[];
}) {
  const [open, setOpen] = useState(false);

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
        <span id="package-components-value" className="text-gray-500">
          {PLACEHOLDER}
        </span>
        <span aria-hidden="true">+</span>
      </button>
      {open && (
        <fieldset
          id="package-components-panel"
          className="rounded-lg border border-input p-2.5"
        >
          <legend className="sr-only">상품구성 선택</legend>
          {products.map((product) => (
            <label key={product.id} className="flex items-center gap-2 py-1">
              <input type="checkbox" />
              {product.name}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
