// 학교 안내문(MTR-004). 회차 없이 올리고, 항목 값은 고른 리포트 항목이다.

import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import { useState } from "react";
import FileList from "@/components/premium-materials/FileList";
import UploadField from "@/components/premium-materials/UploadField";
import { NativeSelect } from "@/components/ui/native-select";

interface Props {
  base: string;
  studentId: string;
  files: PremiumMaterial[];
  canEdit: boolean;
}

export default function GuideSection(props: Props) {
  const { base, studentId, files, canEdit } = props;
  const [item, setItem] = useState<(typeof PREMIUM_ITEMS)[number]["item"]>(
    PREMIUM_ITEMS[0].item,
  );
  return (
    <fieldset className="space-y-2 rounded-sm border p-3">
      <legend className="font-medium">학교 안내문</legend>
      <FileList
        base={base}
        studentId={studentId}
        files={files}
        canEdit={canEdit}
        showItem
      />
      {canEdit ? (
        <>
          <NativeSelect
            aria-label="관련 항목"
            value={item}
            onChange={(event) => setItem(event.target.value as typeof item)}
          >
            {PREMIUM_ITEMS.map((entry) => (
              <option key={entry.item} value={entry.item}>
                {entry.name}
              </option>
            ))}
          </NativeSelect>
          <UploadField
            base={base}
            studentId={studentId}
            label="학교 안내문"
            kind="안내문"
            item={item}
            roundId={null}
          />
        </>
      ) : null}
    </fieldset>
  );
}
