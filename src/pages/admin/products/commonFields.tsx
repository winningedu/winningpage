// 단일 상품과 패키지 상품 등록 화면이 함께 쓰는 칸(PRD-02#7, #13, #14, PRD-04#7, #8, #9).
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import type { ProductStatus } from "@/pages/admin/products/types";

interface DisplayPeriodFieldsProps {
  startsOn: string;
  endsOn: string;
  startsOnError?: string | undefined;
  endsOnError?: string | undefined;
  onStartsOnChange: (value: string) => void;
  onEndsOnChange: (value: string) => void;
}

const STATUS_OPTIONS = [
  { value: "selling", label: "판매 중" },
  { value: "payment_closed", label: "제공 예정" },
  { value: "hidden", label: "숨김" },
] as const satisfies readonly { value: ProductStatus; label: string }[];

const RECOMMEND_OPTIONS = [
  { label: "ON", value: true },
  { label: "OFF", value: false },
] as const;

// 노출 기간 두 칸의 id. 폼의 오류 열쇠와 초점 이동이 같은 값을 쓴다.
export const DISPLAY_PERIOD_IDS = {
  startsOn: "product-display-starts-on",
  endsOn: "product-display-ends-on",
} as const;

// 저장된 노출 상태를 상태 칸의 값으로 읽는다.
export function storedStatus(product: {
  is_active: boolean;
  is_orderable: boolean;
}): ProductStatus {
  if (!product.is_active) return "hidden";
  return product.is_orderable ? "selling" : "payment_closed";
}

// 노출 기간은 비워 두거나 두 일자를 함께 넣고, 마감이 시작보다 이르지 않다.
export function displayPeriodErrors(startsOn: string, endsOn: string) {
  const errors: { startsOn?: string; endsOn?: string } = {};
  if (startsOn === "" && endsOn !== "") {
    errors.startsOn = "시작 일자를 넣어주세요";
  }
  if (startsOn !== "" && endsOn === "") {
    errors.endsOn = "마감 일자를 넣어주세요";
  } else if (startsOn !== "" && endsOn < startsOn) {
    errors.endsOn = "마감 일자는 시작 일자와 같거나 뒤여야 해요";
  }
  return errors;
}

export function FieldError({
  id,
  message,
}: {
  id: string;
  message?: string | undefined;
}) {
  if (!message) return null;
  return (
    <p id={`${id}-error`} className="text-sm text-destructive">
      {message}
    </p>
  );
}

// 입력 칸에 붙이는 id 와 오류 연결 속성.
export function fieldProps(id: string, message?: string | undefined) {
  return {
    id,
    "aria-invalid": Boolean(message),
    "aria-describedby": message ? `${id}-error` : undefined,
  };
}

export function DisplayPeriodFields({
  startsOn,
  endsOn,
  startsOnError,
  endsOnError,
  onStartsOnChange,
  onEndsOnChange,
}: DisplayPeriodFieldsProps) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">노출 기간 설정(달력)</legend>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor={DISPLAY_PERIOD_IDS.startsOn}>시작 일자</Label>
          <Input
            {...fieldProps(DISPLAY_PERIOD_IDS.startsOn, startsOnError)}
            type="date"
            value={startsOn}
            onChange={(event) => onStartsOnChange(event.target.value)}
          />
          <FieldError
            id={DISPLAY_PERIOD_IDS.startsOn}
            message={startsOnError}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={DISPLAY_PERIOD_IDS.endsOn}>마감 일자</Label>
          <Input
            {...fieldProps(DISPLAY_PERIOD_IDS.endsOn, endsOnError)}
            type="date"
            value={endsOn}
            onChange={(event) => onEndsOnChange(event.target.value)}
          />
          <FieldError id={DISPLAY_PERIOD_IDS.endsOn} message={endsOnError} />
        </div>
      </div>
    </fieldset>
  );
}

export function StatusSelect({
  value,
  onChange,
}: {
  value: ProductStatus;
  onChange: (value: ProductStatus) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="product-status">상태 (판매 중이 기본)</Label>
      <NativeSelect
        id="product-status"
        value={value}
        onChange={(event) => onChange(event.target.value as ProductStatus)}
      >
        {STATUS_OPTIONS.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

// null 은 아무것도 고르지 않은 처음 상태이고 그대로 등록하면 OFF 다.
export function RecommendChoices({
  value,
  onChange,
}: {
  value: boolean | null;
  onChange: (value: boolean) => void;
}) {
  return (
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
            aria-checked={value === option.value}
            variant={value === option.value ? "default" : "outline"}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
