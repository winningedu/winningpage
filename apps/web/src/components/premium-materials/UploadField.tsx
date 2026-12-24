import {
  PREMIUM_FILE_RULES,
  type premiumMaterialCreateSchema,
} from "@winning/shared/premium/materials.js";
import type { z } from "zod";
import { useUploadMaterial } from "@/components/premium-materials/api";
import { errorText } from "@/components/premium-materials/errorText";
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

/** 파일을 고르면 바로 올린다. */
export default function UploadField(props: Props) {
  const { base, studentId, label, kind, item, roundId } = props;
  const upload = useUploadMaterial(base, studentId);
  const accept = PREMIUM_FILE_RULES[kind].extensions
    .map((ext) => `.${ext}`)
    .join(",");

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
          if (file) upload.mutate({ file, target: { kind, item, roundId } });
        }}
      />
      {upload.isPending ? <output>올리는 중이에요</output> : null}
      {upload.error ? (
        <p role="alert" className="text-destructive">
          {errorText(upload.error, "자료를 올리지 못했어요.")}
        </p>
      ) : null}
    </div>
  );
}
