import { type ComponentProps, useId } from "react";
import { Input } from "@/components/ui/input";
import { INPUT_CLASS } from "@/pages/admin/coupons/copy";

interface FieldProps extends ComponentProps<"input"> {
  label: string;
  unit?: string;
  error?: string | undefined;
}

// 이름표가 붙은 입력칸. 단위는 칸 오른쪽에 적는다.
export default function Field({ label, unit, error, ...input }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <div className="flex items-center gap-2">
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
