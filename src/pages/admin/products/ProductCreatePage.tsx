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
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { type ProductCategory, useCreateProduct, useProductList } from "./api";
import { PRODUCTS_PATH } from "./paths";

const STATUS_OPTIONS = [
  { value: "selling", label: "판매 중" },
  { value: "payment_closed", label: "제공 예정" },
  { value: "hidden", label: "숨김" },
] as const;

type ProductStatus = (typeof STATUS_OPTIONS)[number]["value"];

const RECOMMEND_OPTIONS = [
  { label: "ON", value: true },
  { label: "OFF", value: false },
] as const;

type CheckedField = "category" | "name" | "startsOn" | "endsOn" | "listPrice";
type FieldErrors = Partial<Record<CheckedField, string>>;

const FIELD_ID: Record<CheckedField, string> = {
  category: "product-category",
  name: "product-name",
  startsOn: "product-display-starts-on",
  endsOn: "product-display-ends-on",
  listPrice: "product-list-price",
};

interface FormValues {
  categoryKey: string;
  name: string;
  startsOn: string;
  endsOn: string;
  listPrice: string;
}

// 입력 칸에 붙이는 id 와 오류 연결 속성.
function fieldProps(field: CheckedField, errors: FieldErrors) {
  return {
    id: FIELD_ID[field],
    "aria-invalid": Boolean(errors[field]),
    "aria-describedby": errors[field] ? `${FIELD_ID[field]}-error` : undefined,
  };
}

function FieldError({
  field,
  errors,
}: {
  field: CheckedField;
  errors: FieldErrors;
}) {
  if (!errors[field]) return null;
  return (
    <p id={`${FIELD_ID[field]}-error`} className="text-sm text-red-600">
      {errors[field]}
    </p>
  );
}

// 비었거나 맞지 않는 칸. 화면 순서대로 담아 첫 칸에 초점을 옮긴다.
// 노출 기간은 비워 두거나 두 일자를 함께 넣는다.
function fieldErrors(values: FormValues): FieldErrors {
  const { categoryKey, name, startsOn, endsOn, listPrice } = values;
  const errors: FieldErrors = {};
  if (categoryKey === "") errors.category = "카테고리를 선택해주세요";
  if (name.trim() === "") errors.name = "상품명을 작성해주세요";
  if (startsOn === "" && endsOn !== "") {
    errors.startsOn = "시작 일자를 넣어주세요";
  }
  if (startsOn !== "" && endsOn === "") {
    errors.endsOn = "마감 일자를 넣어주세요";
  } else if (startsOn !== "" && endsOn < startsOn) {
    errors.endsOn = "마감 일자는 시작 일자와 같거나 뒤여야 해요";
  }
  if (!/^\d+$/.test(listPrice)) errors.listPrice = "정상가를 작성해주세요.";
  return errors;
}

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
  const canEdit = useCanEditSection();
  const create = useCreateProduct();
  // 화면을 연 동안 같은 id 라 다시 눌러도 상품이 두 개 생기지 않는다.
  const [id] = useState(() => crypto.randomUUID());
  const [categoryKey, setCategoryKey] = useState("");
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [status, setStatus] = useState<ProductStatus>("selling");
  // null 은 아무것도 고르지 않은 처음 상태이고 그대로 등록하면 OFF 다.
  const [recommended, setRecommended] = useState<boolean | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  function register(event: React.FormEvent) {
    event.preventDefault();
    const found = fieldErrors({
      categoryKey,
      name,
      startsOn,
      endsOn,
      listPrice,
    });
    setErrors(found);
    const first = Object.keys(found)[0] as CheckedField | undefined;
    if (first) {
      document.getElementById(FIELD_ID[first])?.focus();
      return;
    }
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
        status,
        is_recommended: recommended ?? false,
        display_starts_on: startsOn || null,
        display_ends_on: endsOn || null,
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
            {...fieldProps("category", errors)}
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
          <FieldError field="category" errors={errors} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-name">상품명(필수)</Label>
          <Input
            {...fieldProps("name", errors)}
            value={name}
            maxLength={100}
            placeholder="상품명을 작성해주세요"
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError field="name" errors={errors} />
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
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">노출 범위</legend>
          <p className="text-sm">전체 노출</p>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">
            노출 기간 설정(달력)
          </legend>
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="product-display-starts-on">시작 일자</Label>
              <Input
                {...fieldProps("startsOn", errors)}
                type="date"
                value={startsOn}
                onChange={(event) => setStartsOn(event.target.value)}
              />
              <FieldError field="startsOn" errors={errors} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="product-display-ends-on">마감 일자</Label>
              <Input
                {...fieldProps("endsOn", errors)}
                type="date"
                value={endsOn}
                onChange={(event) => setEndsOn(event.target.value)}
              />
              <FieldError field="endsOn" errors={errors} />
            </div>
          </div>
        </fieldset>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-list-price">정상가(원) (필수)</Label>
          <Input
            {...fieldProps("listPrice", errors)}
            type="number"
            min={0}
            step={1}
            value={listPrice}
            placeholder="정상가를 작성해주세요."
            onChange={(event) => setListPrice(event.target.value)}
          />
          <FieldError field="listPrice" errors={errors} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-status">상태 (판매 중이 기본)</Label>
          <NativeSelect
            id="product-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as ProductStatus)}
          >
            {STATUS_OPTIONS.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {option.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <span id="product-recommend-label" className="text-sm font-medium">
            추천배지
          </span>
          <div
            role="radiogroup"
            aria-labelledby="product-recommend-label"
            className="flex gap-2"
          >
            {RECOMMEND_OPTIONS.map((option) => (
              <Button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={recommended === option.value}
                variant={recommended === option.value ? "default" : "outline"}
                onClick={() => setRecommended(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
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
          <Button type="submit" disabled={create.isPending}>
            등록
          </Button>
        )}
      </div>
    </form>
  );
}
