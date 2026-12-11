import { type Ref, useEffect, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { INPUT_CLASS } from "@/pages/admin/coupons/copy";

// 조회마다 접속기록이 남아서 글자마다 부르지 않고 입력이 멈춘 뒤에 부른다.
const SEARCH_DEBOUNCE_MS = 300;

interface TargetSearchProps {
  label: string;
  error: string | undefined;
  inputRef?: Ref<HTMLInputElement>;
  term: string;
  onTermChange: (term: string) => void;
  onSearch: (q: string) => void;
  options: { id: string; line: string }[];
  onPick: (id: string) => void;
}

// 발행 대상 검색(CPN-02-1). 검색칸에 글자를 넣으면 맞는 줄이 아래에 뜨고, 줄을 누르면 고른다.
export default function TargetSearch({
  label,
  error,
  inputRef,
  term,
  onTermChange,
  onSearch,
  options,
  onPick,
}: TargetSearchProps) {
  const errorId = useId();

  useEffect(() => {
    const timer = setTimeout(() => onSearch(term.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [term, onSearch]);

  return (
    <div className="flex flex-col gap-2">
      <Input
        ref={inputRef}
        type="search"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={`${INPUT_CLASS} bg-white`}
        value={term}
        onChange={(e) => onTermChange(e.target.value)}
      />
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
      {term.trim() !== "" && options.length > 0 && (
        <ul className="flex flex-col rounded-md border">
          {options.map((option) => (
            <li key={option.id}>
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => onPick(option.id)}
              >
                {option.line}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
