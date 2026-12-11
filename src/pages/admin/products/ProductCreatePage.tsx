import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { type ProductCategory, useCreateProduct, useProductList } from "./api";
import { PRODUCTS_PATH } from "./paths";

// 단일 상품 등록(PRD-02). 카테고리 선택지는 목록 조회 결과에서 읽는다.
export default function ProductCreatePage() {
  const query = useProductList();

  if (query.isPending) {
    return <p className="bg-white p-6 text-sm shadow-sm">불러오는 중입니다.</p>;
  }
  if (query.isError) {
    return (
      <p role="alert" className="bg-white p-6 text-sm text-red-600 shadow-sm">
        카테고리를 불러오지 못했어요.
      </p>
    );
  }
  return <ProductCreateForm categories={query.data.categories} />;
}

function ProductCreateForm({ categories }: { categories: ProductCategory[] }) {
  const navigate = useNavigate();
  const create = useCreateProduct();
  // 화면을 연 동안 같은 id 라 다시 눌러도 상품이 두 개 생기지 않는다.
  const [id] = useState(() => crypto.randomUUID());
  const [categoryKey, setCategoryKey] = useState("");
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [listPrice, setListPrice] = useState("");

  function register(event: React.FormEvent) {
    event.preventDefault();
    const price = Number(listPrice);
    create.mutate(
      {
        id,
        category_key: categoryKey,
        name,
        summary,
        list_price: price,
        // 할인율이 아직 없어 판매가는 정상가와 같다.
        price,
        status: "selling",
        is_recommended: false,
        display_starts_on: null,
        display_ends_on: null,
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
    <form noValidate onSubmit={register} className="bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold">단일 상품</h1>

      <div className="mt-6 flex max-w-xl flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-category">카테고리(필수)</Label>
          <NativeSelect
            id="product-category"
            value={categoryKey}
            onChange={(event) => setCategoryKey(event.target.value)}
          >
            <NativeSelectOption value="">선택</NativeSelectOption>
            {categories.map((category) => (
              <NativeSelectOption key={category.key} value={category.key}>
                {category.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-name">상품명(필수)</Label>
          <Input
            id="product-name"
            value={name}
            maxLength={100}
            placeholder="상품명을 작성해주세요"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-summary">상품 간단 설명</Label>
          <Input
            id="product-summary"
            value={summary}
            maxLength={500}
            placeholder="설명을 작성해주세요(10% 할인 등)"
            onChange={(event) => setSummary(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-list-price">정상가(원) (필수)</Label>
          <Input
            id="product-list-price"
            type="number"
            min={0}
            step={1}
            value={listPrice}
            placeholder="정상가를 작성해주세요."
            onChange={(event) => setListPrice(event.target.value)}
          />
        </div>
      </div>

      <div className="mt-8 flex justify-end gap-2">
        <Button type="submit" disabled={create.isPending}>
          등록
        </Button>
      </div>
    </form>
  );
}
