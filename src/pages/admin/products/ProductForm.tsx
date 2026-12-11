import { useState } from "react";
import { useNavigate } from "react-router";
import {
  MIN_SALE_PRICE,
  needsBaseMonthlyPrice,
  salePrice,
} from "#core/product/price.js";
import { PASS_VALIDITY_DAYS } from "#shared/products/contract.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  type ProductCategory,
  useCreateProduct,
} from "@/pages/admin/products/api";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";
import RadioChoices from "@/pages/admin/products/RadioChoices";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastSuccess } from "@/pages/admin/shared/adminToast";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

type ProductStatus = (typeof STATUS_OPTIONS)[number]["value"];
type ValidityUnit = (typeof VALIDITY_CHOICES)[number]["value"];
type CountMode = (typeof COUNT_CHOICES)[number]["value"];
type CheckedField =
  | "category"
  | "name"
  | "startsOn"
  | "endsOn"
  | "validity"
  | "count"
  | "listPrice"
  | "discountRate"
  | "basePrice";
type FieldErrors = Partial<Record<CheckedField, string>>;
interface FormValues {
  categoryKey: string;
  name: string;
  startsOn: string;
  endsOn: string;
  unit: ValidityUnit;
  validityValue: string;
  countMode: CountMode;
  count: string;
  listPrice: string;
  discountRate: string;
  basePrice: string;
}

const STATUS_OPTIONS = [
  { value: "selling", label: "판매 중" },
  { value: "payment_closed", label: "제공 예정" },
  { value: "hidden", label: "숨김" },
] as const;

const VALIDITY_CHOICES = [
  { value: "day", label: "일자 입력" },
  { value: "month", label: "월 입력" },
] as const;

const COUNT_CHOICES = [
  { value: "none", label: "설정 안 함" },
  { value: "count", label: "사용 가능 횟수 입력" },
] as const;

const POSITIVE_INTEGER = /^[1-9]\d*$/;

// 정상가(원)와 할인율(1~99 정수 %). 비운 할인율은 할인 없음이다.
const WON = /^\d+$/;
const DISCOUNT_RATE = /^[1-9]\d?$/;

const RECOMMEND_OPTIONS = [
  { label: "ON", value: true },
  { label: "OFF", value: false },
] as const;

const FIELD_ID: Record<CheckedField, string> = {
  category: "product-category",
  name: "product-name",
  startsOn: "product-display-starts-on",
  endsOn: "product-display-ends-on",
  validity: "product-validity",
  count: "product-session-quota",
  listPrice: "product-list-price",
  discountRate: "product-discount-rate",
  basePrice: "product-base-monthly-price",
};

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

// 횟수 상품의 일자 입력은 30일로 고정한다. 사람이 넣지 않는다.
function isFixedValidity(unit: ValidityUnit, countMode: CountMode) {
  return unit === "day" && countMode === "count";
}

// 판매가격 칸에 보일 값. 정상가나 할인율이 맞지 않으면 null 이다.
function previewPrice(listPrice: string, discountRate: string) {
  if (!WON.test(listPrice)) return null;
  if (discountRate === "") return salePrice(Number(listPrice), null);
  if (!DISCOUNT_RATE.test(discountRate)) return null;
  return salePrice(Number(listPrice), Number(discountRate));
}

// 기준 월 정가 칸을 두는 장기이용 할인 상품인지.
function isLongTermDiscount(unit: ValidityUnit, discountRate: string) {
  const rate = discountRate === "" ? null : Number(discountRate);
  return needsBaseMonthlyPrice(unit, rate);
}

// 비었거나 맞지 않는 칸. 화면 순서대로 담아 첫 칸에 초점을 옮긴다.
// 노출 기간은 비워 두거나 두 일자를 함께 넣는다.
function fieldErrors(values: FormValues): FieldErrors {
  const { categoryKey, name, startsOn, endsOn, listPrice } = values;
  const { unit, validityValue, countMode, count, discountRate, basePrice } =
    values;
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
  if (unit === "day" && countMode === "none") {
    errors.validity = `일자 입력은 횟수 상품(구매일부터 ${PASS_VALIDITY_DAYS}일)에만 써요. 기간제 상품은 월 입력으로 넣어주세요.`;
  } else if (unit === "month" && !POSITIVE_INTEGER.test(validityValue)) {
    errors.validity = "유효기간을 작성해주세요.";
  }
  if (countMode === "count" && !POSITIVE_INTEGER.test(count)) {
    errors.count = "사용 가능 횟수를 작성해주세요.";
  }
  if (!WON.test(listPrice)) errors.listPrice = "정상가를 작성해주세요.";
  const price = previewPrice(listPrice, discountRate);
  if (discountRate !== "" && !DISCOUNT_RATE.test(discountRate)) {
    errors.discountRate = "할인율은 1부터 99까지의 정수로 넣어주세요.";
  } else if (discountRate !== "" && price !== null && price < MIN_SALE_PRICE) {
    errors.discountRate = `판매가격이 ${MIN_SALE_PRICE}원보다 적어지는 할인율은 저장할 수 없어요.`;
  }
  if (
    isLongTermDiscount(unit, discountRate) &&
    !POSITIVE_INTEGER.test(basePrice)
  ) {
    errors.basePrice = "기준 월 정가를 작성해주세요.";
  }
  return errors;
}

// 단일 상품 입력 폼. 필수 칸을 확인한 뒤 등록한다.
export default function ProductForm({
  categories,
}: {
  categories: ProductCategory[];
}) {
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
  const [unit, setUnit] = useState<ValidityUnit>("day");
  const [validityValue, setValidityValue] = useState("");
  const [countMode, setCountMode] = useState<CountMode>("none");
  const [count, setCount] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [discountRate, setDiscountRate] = useState("");
  const [basePrice, setBasePrice] = useState("");
  const [status, setStatus] = useState<ProductStatus>("selling");
  // null 은 아무것도 고르지 않은 처음 상태이고 그대로 등록하면 OFF 다.
  const [recommended, setRecommended] = useState<boolean | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  const fixedValidity = isFixedValidity(unit, countMode);
  const longTermDiscount = isLongTermDiscount(unit, discountRate);

  function register(event: React.FormEvent) {
    event.preventDefault();
    const found = fieldErrors({
      categoryKey,
      name,
      startsOn,
      endsOn,
      unit,
      validityValue,
      countMode,
      count,
      listPrice,
      discountRate,
      basePrice,
    });
    setErrors(found);
    const first = Object.keys(found)[0] as CheckedField | undefined;
    if (first) {
      document.getElementById(FIELD_ID[first])?.focus();
      return;
    }
    create.mutate(
      {
        id,
        category_key: categoryKey,
        name,
        summary,
        list_price: Number(listPrice),
        discount_rate: discountRate === "" ? null : Number(discountRate),
        base_monthly_price: longTermDiscount ? Number(basePrice) : null,
        status,
        is_recommended: recommended ?? false,
        display_starts_on: startsOn || null,
        display_ends_on: endsOn || null,
        validity: {
          unit,
          value: fixedValidity ? PASS_VALIDITY_DAYS : Number(validityValue),
        },
        session_quota: countMode === "count" ? Number(count) : null,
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
        <RadioChoices
          legend="유효기간 설정"
          name="product-validity-unit"
          choices={VALIDITY_CHOICES}
          selected={unit}
          onSelect={setUnit}
        >
          <div className="flex items-center gap-2">
            <Input
              {...fieldProps("validity", errors)}
              type="number"
              min={1}
              step={1}
              aria-label="유효기간 숫자"
              className="w-32"
              readOnly={fixedValidity}
              value={fixedValidity ? PASS_VALIDITY_DAYS : validityValue}
              onChange={(event) => setValidityValue(event.target.value)}
            />
            <span className="text-sm">{unit === "day" ? "일" : "월"}</span>
          </div>
          {fixedValidity && (
            <p className="text-sm text-gray-500">
              횟수 상품은 구매일부터 {PASS_VALIDITY_DAYS}일까지 써요.
            </p>
          )}
          <FieldError field="validity" errors={errors} />
        </RadioChoices>
        <RadioChoices
          legend="횟수 설정"
          name="product-count-mode"
          choices={COUNT_CHOICES}
          selected={countMode}
          onSelect={setCountMode}
        >
          {countMode === "count" && (
            <div className="flex items-center gap-2">
              <Input
                {...fieldProps("count", errors)}
                type="number"
                min={1}
                step={1}
                aria-label="사용 가능 횟수 숫자"
                className="w-32"
                value={count}
                onChange={(event) => setCount(event.target.value)}
              />
              <span className="text-sm">회</span>
            </div>
          )}
          <FieldError field="count" errors={errors} />
        </RadioChoices>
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
          <Label htmlFor="product-discount-rate">할인율(%)</Label>
          <Input
            {...fieldProps("discountRate", errors)}
            type="number"
            min={1}
            max={99}
            step={1}
            value={discountRate}
            placeholder="할인율을 작성해주세요."
            onChange={(event) => setDiscountRate(event.target.value)}
          />
          <FieldError field="discountRate" errors={errors} />
        </div>
        {longTermDiscount && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="product-base-monthly-price">기준 월 정가(원)</Label>
            <Input
              {...fieldProps("basePrice", errors)}
              type="number"
              min={1}
              step={1}
              value={basePrice}
              onChange={(event) => setBasePrice(event.target.value)}
            />
            <FieldError field="basePrice" errors={errors} />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="product-price">판매가격 (자동 필수입력되도록)</Label>
          <Input
            id="product-price"
            readOnly
            value={previewPrice(listPrice, discountRate) ?? ""}
            placeholder="자동입력"
          />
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
