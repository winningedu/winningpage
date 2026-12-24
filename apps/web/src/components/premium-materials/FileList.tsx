import { formatDate } from "@winning/core/time/format.js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import { useDownloadMaterial } from "@/components/premium-materials/api";
import DeleteButton from "@/components/premium-materials/DeleteButton";
import { errorText } from "@/components/premium-materials/errorText";
import { Button } from "@/components/ui/button";

interface Props {
  base: string;
  studentId: string;
  files: PremiumMaterial[];
  canEdit: boolean;
  /** 항목별 묶음 밖(안내문)에서는 항목 이름을 함께 보인다. */
  showItem?: boolean;
}

export default function FileList(props: Props) {
  const { base, studentId, files, canEdit, showItem } = props;
  const download = useDownloadMaterial(base);
  if (files.length === 0) return null;
  return (
    <ul className="space-y-1">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{file.fileName}</span>
          {showItem ? <span>{file.item}</span> : null}
          <span className="text-muted-foreground">
            {formatDate(file.createdAt)}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={download.isPending}
            onClick={() => download.mutate(file.id)}
          >
            내려받기
          </Button>
          {canEdit ? (
            <DeleteButton base={base} studentId={studentId} id={file.id} />
          ) : null}
        </li>
      ))}
      {download.error ? (
        <li role="alert" className="text-destructive">
          {errorText(download.error, "내려받지 못했어요.")}
        </li>
      ) : null}
    </ul>
  );
}
