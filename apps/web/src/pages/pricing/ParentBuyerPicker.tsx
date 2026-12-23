import { cn } from "@/lib/utils";

interface BuyerOption {
  /** 본인은 null, 자녀는 학생 프로필 id. */
  id: string | null;
  label: string;
}

interface ParentBuyerPickerProps {
  options: BuyerOption[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

// 학부모가 결제 대상(본인 또는 승인된 자녀)을 고른다. 폭이 좁은 화면에서는 줄을 바꿔 쌓인다.
export default function ParentBuyerPicker({
  options,
  selectedId,
  onSelect,
}: ParentBuyerPickerProps) {
  return (
    <div className="mb-8">
      <p className="text-[1rem] font-semibold text-ink">
        누구의 서비스를 결제할까요?
      </p>
      <div
        role="radiogroup"
        aria-label="결제 대상"
        className="mt-3 flex flex-wrap gap-2"
      >
        {options.map((option) => {
          const checked = option.id === selectedId;
          return (
            <label
              key={option.id ?? "self"}
              className={cn(
                "min-w-[5rem] cursor-pointer rounded-lg border px-4 py-2.5 text-center text-[0.875rem] font-medium transition",
                checked
                  ? "border-primary bg-surface-info text-primary"
                  : "border-line text-ink hover:bg-surface-card",
              )}
            >
              <input
                type="radio"
                name="parent-buyer"
                className="sr-only"
                checked={checked}
                onChange={() => onSelect(option.id)}
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </div>
  );
}
