import { type ComponentProps, type ReactNode, useId } from "react";
import { Input } from "@/components/ui/input";
import { INPUT_CLASS } from "@/pages/admin/coupons/copy";

interface FieldProps extends ComponentProps<"input"> {
  label: string;
  unit?: string;
  // 칸 왼쪽에 함께 두는 고르는 칸.
  lead?: ReactNode;
  error?: string | undefined;
}

// 이름표가 붙은 입력칸. 단위는 칸 오른쪽에 적는다.
export default function Field({
  label,
  unit,
  lead,
  error,
  ...input
}: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-2">
        {lead}
        <Input
          id={id}
          className={`${INPUT_CLASS} bg-white`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          {...input}
        />
        {unit && <span className="text-sm">{unit}</span>}
      </div>
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
