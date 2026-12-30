import type { DesignationParentList } from "@winning/shared/premium/designation.js";
import { Input } from "@/components/ui/input";
import { timeZoneOptions } from "@/lib/timeZones";
import type { TermForm } from "@/pages/admin/premium-designations/types";
import { Field, Select, Toggle } from "@/pages/admin/shared/formFields";

interface TermFieldsProps {
  form: TermForm;
  onChange: (patch: Partial<TermForm>) => void;
  parents: DesignationParentList["items"];
  parentsFailed: boolean;
  // 닫힌 지정은 계약 학부모와 선택 동의만 바꿀 수 있다.
  closed?: boolean;
}

export default function TermFields({
  form,
  onChange,
  parents,
  parentsFailed,
  closed = false,
}: TermFieldsProps) {
  const date = (key: "startDate" | "endDate" | "birthDate", label: string) => (
    <Field label={label}>
      <Input
        type="date"
        value={form[key]}
        disabled={closed}
        onChange={(event) => onChange({ [key]: event.target.value })}
      />
    </Field>
  );

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {date("startDate", "시작일")}
      {date("endDate", "종료일")}
      {form.startDate && form.endDate && form.endDate < form.startDate ? (
        <p role="alert" className="text-destructive text-sm md:col-span-2">
          종료일은 시작일보다 앞설 수 없습니다.
        </p>
      ) : null}
      <Field label="시간대">
        <select
          className="h-10 w-full rounded-sm border px-2 disabled:opacity-50"
          value={form.timeZone}
          disabled={closed}
          onChange={(event) => onChange({ timeZone: event.target.value })}
        >
          <option value="">시간대를 선택하세요</option>
          {timeZoneOptions(form.timeZone).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="휴대폰">
        <Input
          type="tel"
          value={form.phone}
          disabled={closed}
          onChange={(event) => onChange({ phone: event.target.value })}
        />
      </Field>
      {date("birthDate", "생년월일(선택)")}
      <Field label="계약 학부모(선택, 승인된 연결만)">
        <Select
          value={form.contractParentId}
          // 공유 동의는 그 학부모에게 준 것이라 학부모가 바뀌면 끈다.
          onChange={(contractParentId) =>
            onChange({ contractParentId, parentShareConsent: false })
          }
        >
          <option value="">없음</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.name ?? "이름 없음"}
            </option>
          ))}
        </Select>
      </Field>
      {parentsFailed ? (
        <p role="alert" className="text-destructive text-sm md:col-span-2">
          학부모를 불러오지 못했습니다.
        </p>
      ) : null}
      <Toggle
        label="14세 미만 서면 동의 확인"
        checked={form.under14Consent}
        disabled={closed}
        onChange={(under14Consent) => onChange({ under14Consent })}
      />
      <Toggle
        label="학부모 정보 공유 동의(선택)"
        checked={form.parentShareConsent}
        onChange={(parentShareConsent) => onChange({ parentShareConsent })}
      />
    </div>
  );
}
