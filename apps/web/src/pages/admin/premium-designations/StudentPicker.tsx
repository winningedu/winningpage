import type { DesignationStudentList } from "@winning/shared/premium/designation.js";
import { type FormEvent, useState } from "react";
import { Input } from "@/components/ui/input";
import { useStudentSearch } from "@/pages/admin/premium-designations/api";
import { ActionButton, Field } from "@/pages/admin/shared/formFields";

interface StudentPickerProps {
  onPick: (student: DesignationStudentList["items"][number]) => void;
}

export default function StudentPicker({ onPick }: StudentPickerProps) {
  const [keyword, setKeyword] = useState("");
  const [submitted, setSubmitted] = useState("");
  const { data, error } = useStudentSearch(submitted);

  function search(event: FormEvent) {
    event.preventDefault();
    setSubmitted(keyword.trim());
  }

  return (
    <div className="space-y-2">
      <form className="flex items-end gap-2" onSubmit={search}>
        <Field label="학생 검색">
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </Field>
        <ActionButton type="submit" variant="light">
          검색
        </ActionButton>
      </form>
      {error ? <p role="alert">회원을 검색하지 못했습니다.</p> : null}
      {data?.items.length === 0 ? <p>검색 결과가 없습니다.</p> : null}
      <ul className="space-y-1">
        {data?.items.map((student) => (
          <li key={student.id}>
            <ActionButton variant="light" onClick={() => onPick(student)}>
              {[student.name ?? "이름 없음", student.grade, student.phone]
                .filter(Boolean)
                .join(" / ")}
            </ActionButton>
          </li>
        ))}
      </ul>
      {data && data.total > data.items.length ? (
        <p>
          {data.total}명 중 {data.items.length}명만 보입니다. 검색어를 더
          입력하세요.
        </p>
      ) : null}
    </div>
  );
}
