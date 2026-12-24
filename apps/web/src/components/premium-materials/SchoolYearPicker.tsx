// 자료함의 학년도 고르기. 지난 학년도 자료는 골라서 본다.

import { Button } from "@/components/ui/button";

interface Props {
  year: number;
  onChange: (year: number) => void;
}

export default function SchoolYearPicker({ year, onChange }: Props) {
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange(year - 1)}
      >
        이전 학년도
      </Button>
      <p>{year}학년도</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange(year + 1)}
      >
        다음 학년도
      </Button>
    </div>
  );
}
