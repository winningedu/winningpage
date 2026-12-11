import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  type AdminProduct,
  type ProductCategory,
  useCreatePackage,
  useProductList,
} from "@/pages/admin/products/api";
import {
  DisplayPeriodFields,
  FieldError,
  fieldProps,
  type ProductStatus,
  RecommendChoices,
  StatusSelect,
} from "@/pages/admin/products/commonFields";
import PackageComponentPicker from "@/pages/admin/products/PackageComponentPicker";
import { packageBody, packageErrors } from "@/pages/admin/products/packageForm";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";
import TenantScopeField from "@/pages/admin/products/TenantScopeField";
import type { ComponentDraft } from "@/pages/admin/products/types";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

// 패키지 상품 등록(PRD-04). 카테고리 선택지는 목록 조회 결과에서 읽는다.
export default function PackageFormPage() {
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
  return (
    <PackageForm
      categories={query.data.categories}
      singles={query.data.items.filter((item) => !item.is_bundle)}
    />
  );
}

function PackageForm({
  categories,
  singles,
}: {
  categories: ProductCategory[];
  singles: AdminProduct[];
}) {
  const navigate = useNavigate();
  const canEdit = useCanEditSection();
  const [categoryKey, setCategoryKey] = useState("");
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [components, setComponents] = useState<ComponentDraft[]>([]);
  const [custom, setCustom] = useState(false);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [price, setPrice] = useState("");
  const [status, setStatus] = useState<ProductStatus>("selling");
  const [recommended, setRecommended] = useState<boolean | null>(null);
  const create = useCreatePackage();
  const [errors, setErrors] = useState<Record<string, string>>({});
  // 화면을 연 동안 같은 id 라 다시 눌러도 상품이 두 개 생기지 않는다.
  const [id] = useState(() => crypto.randomUUID());

  function register(event: React.FormEvent) {
    event.preventDefault();
    const values = {
      categoryKey,
      name,
      summary,
      custom,
      tenantId,
      startsOn,
      endsOn,
      components,
      listPrice,
      price,
      status,
      recommended,
    };
    const found = packageErrors(values);
    // 오류 칸에 초점을 옮길 수 있게 먼저 그린다.
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    const body = packageBody(values);
    create.mutate(
      { ...body, id, category_key: categoryKey },
      {
        onSuccess: () => {
          toastSuccess("저장 완료");
          navigate(PRODUCTS_PATH);
        },
        onError: (error: Error) => reportAdminError("상품 저장 실패", error),
      },
    );
  }

  return (
    <form noValidate onSubmit={register} className="bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold">패키지 상품</h1>

      <fieldset
        disabled={!canEdit}
        className="mt-6 flex max-w-xl flex-col gap-5"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="package-category">카테고리(필수)</Label>
          <NativeSelect
            {...fieldProps("package-category", errors["package-category"])}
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
          <FieldError
            id="package-category"
            message={errors["package-category"]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="package-name">패키지 상품명(필수)</Label>
          <Input
            {...fieldProps("package-name", errors["package-name"])}
            value={name}
            maxLength={100}
            placeholder="상품명을 작성해주세요"
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError id="package-name" message={errors["package-name"]} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="package-summary">상품 간단 설명</Label>
          <Input
            id="package-summary"
            value={summary}
            maxLength={500}
            placeholder="설명을 작성해주세요(10% 할인 등)"
            onChange={(event) => setSummary(event.target.value)}
          />
        </div>
        <PackageComponentPicker
          products={singles}
          picked={components}
          errors={errors}
          onChange={setComponents}
        />
        <TenantScopeField
          custom={custom}
          tenantId={tenantId}
          error={errors["package-tenant"]}
          onCustomChange={setCustom}
          onTenantChange={setTenantId}
        />
        <DisplayPeriodFields
          startsOn={startsOn}
          endsOn={endsOn}
          startsOnError={errors["product-display-starts-on"]}
          endsOnError={errors["product-display-ends-on"]}
          onStartsOnChange={setStartsOn}
          onEndsOnChange={setEndsOn}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="package-list-price">정상가(원) (필수)</Label>
          <Input
            {...fieldProps("package-list-price", errors["package-list-price"])}
            type="number"
            min={0}
            step={1}
            value={listPrice}
            placeholder="정상가를 작성해주세요."
            onChange={(event) => setListPrice(event.target.value)}
          />
          <FieldError
            id="package-list-price"
            message={errors["package-list-price"]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="package-price">판매가격(원) (필수)</Label>
          <Input
            {...fieldProps("package-price", errors["package-price"])}
            type="number"
            min={0}
            step={1}
            value={price}
            placeholder="판매가격을 작성해주세요."
            onChange={(event) => setPrice(event.target.value)}
          />
          <FieldError id="package-price" message={errors["package-price"]} />
        </div>
        <StatusSelect value={status} onChange={setStatus} />
        <RecommendChoices value={recommended} onChange={setRecommended} />
      </fieldset>

      <div className="mt-8 flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate(PRODUCTS_PATH)}
        >
          뒤로가기
        </Button>
        {canEdit && <Button type="submit">등록</Button>}
      </div>
    </form>
  );
}
