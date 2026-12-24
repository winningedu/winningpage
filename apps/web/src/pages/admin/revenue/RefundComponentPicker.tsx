// 패키지처럼 구성이 둘 이상인 항목에서 환불할 구성을 고른다(REV-01-2#6). 처음에는 모두 골라져 있다.

import type { ManualRefundContext } from "@winning/shared/refund/manual.js";

interface RefundComponentPickerProps {
  components: ManualRefundContext["items"][number]["components"];
  excluded: string[];
  onToggle: (grantId: string) => void;
}

export default function RefundComponentPicker({
  components,
  excluded,
  onToggle,
}: RefundComponentPickerProps) {
  return (
    <ul className="grid gap-1 pl-6">
      {components.map((component) => (
        <li key={component.grant_id}>
          <label className="flex min-h-6 items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={!excluded.includes(component.grant_id)}
              onChange={() => onToggle(component.grant_id)}
            />
            {component.name}
          </label>
        </li>
      ))}
    </ul>
  );
}
