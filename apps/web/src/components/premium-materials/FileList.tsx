import { formatDate } from "@winning/core/time/format.js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";

export default function FileList({ files }: { files: PremiumMaterial[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="space-y-1">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{file.fileName}</span>
          <span className="text-muted-foreground">
            {formatDate(file.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
