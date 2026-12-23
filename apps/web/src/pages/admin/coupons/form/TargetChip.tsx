import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface TargetChipProps {
  line: string;
  onRemove: () => void;
}

// 고른 발행 대상 한 곳(그룹)이나 한 명(고객)의 칩.
export default function TargetChip({ line, onRemove }: TargetChipProps) {
  return (
    <li className="flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-sm">
      {line}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`${line} 빼기`}
        onClick={onRemove}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  );
}
