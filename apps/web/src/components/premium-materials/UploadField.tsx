import {
  hasStudentRecordName,
  STUDENT_RECORD_NAME_MESSAGE,
} from "@winning/shared/common/studentRecord.js";
import {
  PREMIUM_FILE_RULES,
  type premiumMaterialCreateSchema,
} from "@winning/shared/premium/materials.js";
import { useState } from "react";
import type { z } from "zod";
import { useUploadMaterial } from "@/components/premium-materials/api";
import { errorText } from "@/components/premium-materials/errorText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CreateInput = z.input<typeof premiumMaterialCreateSchema>;

interface Props {
  base: string;
  studentId: string;
  label: string;
  kind: CreateInput["kind"];
  item: CreateInput["item"];
  roundId: string | null;
}

// 서버도 같은 규칙으로 다시 확인한다. 여기서는 올리기 전에 알 수 있는 것만 거른다.
function rejectionOf(kind: CreateInput["kind"], file: File) {
  const { maxBytes, extensions } = PREMIUM_FILE_RULES[kind];
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (hasStudentRecordName(file.name)) return STUDENT_RECORD_NAME_MESSAGE;
  if (!extensions.some((allowed) => allowed === ext)) {
    return "올릴 수 없는 파일 형식이에요.";
  }
  if (file.size > maxBytes) {
    return `파일이 너무 커요. ${maxBytes / (1024 * 1024)}MB까지 올릴 수 있어요.`;
  }
  return null;
}

/** 파일을 고르면 바로 올린다. */
export default function UploadField(props: Props) {
  const { base, studentId, label, kind, item, roundId } = props;
  const upload = useUploadMaterial(base, studentId);
  const [rejection, setRejection] = useState<string | null>(null);
  const accept = PREMIUM_FILE_RULES[kind].extensions
    .map((ext) => `.${ext}`)
    .join(",");

  const problem =
    rejection ??
    (upload.error ? errorText(upload.error, "자료를 올리지 못했어요.") : null);

  return (
    <div>
      <Input
        type="file"
        aria-label={`${label} 파일`}
        accept={accept}
        disabled={upload.isPending}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // 실패한 뒤 같은 파일을 다시 고를 수 있게 비운다.
          event.target.value = "";
          if (!file) return;
          const reason = rejectionOf(kind, file);
          setRejection(reason);
          if (!reason) upload.start({ file, target: { kind, item, roundId } });
        }}
      />
      {upload.isPending ? <output>올리는 중이에요</output> : null}
      {problem ? (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      ) : null}
      {upload.resume ? (
        <Button type="button" size="sm" onClick={upload.resume}>
          이어서 올리기
        </Button>
      ) : null}
    </div>
  );
}
