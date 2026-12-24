import type { DesignationStudentList } from "@winning/shared/premium/designation.js";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { useStudentSearch } from "@/pages/admin/premium-designations/api";
import { ActionButton, Field } from "@/pages/admin/shared/formFields";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";

interface StudentPickerProps {
  onPick: (student: DesignationStudentList["items"][number]) => void;
}

const SEARCH_DEBOUNCE_MS = 300;

export default function StudentPicker({ onPick }: StudentPickerProps) {
  const [keyword, setKeyword] = useState("");
  const [submitted, setSubmitted] = useState("");
  const query = useStudentSearch(submitted);
  const { error, isLoading, isPlaceholderData } = query;
  // 검색어를 지우면 앞 결과를 남기지 않는다.
  const data = submitted === "" ? undefined : query.data;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setSubmitted(keyword.trim()),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [keyword]);

  return (
    <div className="space-y-2">
      <Field label="학생 검색(이름, 휴대폰 뒤 4자리)">
        <Input
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
      </Field>
      {isLoading ? (
        <AdminTableSkeleton
          columns={1}
          rows={3}
          label="회원을 검색하는 중입니다."
        />
      ) : null}
      {error ? <p role="alert">회원을 검색하지 못했습니다.</p> : null}
      {data?.items.length === 0 ? <p>검색 결과가 없습니다.</p> : null}
      <ul className={isPlaceholderData ? "space-y-1 opacity-60" : "space-y-1"}>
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
