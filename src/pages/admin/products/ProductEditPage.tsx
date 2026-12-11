import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  type AdminProduct,
  useProductList,
  useUpdateProduct,
} from "@/pages/admin/products/api";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

const RECOMMEND_OPTIONS = [
  { label: "ON", value: true },
  { label: "OFF", value: false },
] as const;

// 단일 상품 수정(PRD-03#1, #3). 지금은 추천배지만 고친다. 상품은 목록 조회 결과에서 읽는다.
export default function ProductEditPage() {
  const { id } = useParams();
  const query = useProductList();

  if (query.isPending) {
    return <p className="bg-white p-6 text-sm shadow-sm">불러오는 중입니다.</p>;
  }
  if (query.isError) {
    return (
      <p role="alert" className="bg-white p-6 text-sm text-red-600 shadow-sm">
        상품을 불러오지 못했어요.
      </p>
    );
  }
  const product = query.data.items.find((item) => item.id === id);
  // 묶음 상품은 이 화면에서 고치지 않는다.
  if (!product || product.is_bundle) {
    return (
      <div className="bg-white p-6 text-sm shadow-sm">
        <p>수정할 수 있는 상품이 아니에요.</p>
        <Link className="mt-3 inline-block underline" to={PRODUCTS_PATH}>
          목록으로
        </Link>
      </div>
    );
  }
  return <ProductEditForm product={product} />;
}

function ProductEditForm({ product }: { product: AdminProduct }) {
  const navigate = useNavigate();
  const canEdit = useCanEditSection();
  const update = useUpdateProduct(product.id);
  const [recommended, setRecommended] = useState(product.is_recommended);

  function save() {
    update.mutate(
      {
        name: product.name,
        summary: product.badge,
        status: !product.is_active
          ? "hidden"
          : product.is_orderable
            ? "selling"
            : "payment_closed",
        is_recommended: recommended,
        display_starts_on: product.display_starts_on,
        display_ends_on: product.display_ends_on,
        base_monthly_price: product.base_monthly_price,
        pricing: null,
        terms: null,
      },
      {
        onSuccess: () => {
          toastSuccess("저장 완료");
          navigate(PRODUCTS_PATH);
        },
        onError: (error) => reportAdminError("상품 저장 실패", error),
      },
    );
  }

  return (
    <div className="bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold">단일 상품</h1>

      <div className="mt-6 flex items-center gap-4">
        <span id="recommend-label" className="w-24 text-sm font-medium">
          추천배지
        </span>
        <div
          role="radiogroup"
          aria-labelledby="recommend-label"
          className="flex gap-2"
        >
          {RECOMMEND_OPTIONS.map((option) => (
            <Button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={recommended === option.value}
              disabled={!canEdit}
              variant={recommended === option.value ? "default" : "outline"}
              onClick={() => setRecommended(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="mt-8 flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate(PRODUCTS_PATH)}
        >
          뒤로가기
        </Button>
        {canEdit && (
          <Button type="button" disabled={update.isPending} onClick={save}>
            등록
          </Button>
        )}
      </div>
    </div>
  );
}
