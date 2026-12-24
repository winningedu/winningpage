// 학교 안내문(MTR-004). 회차 없이 올린다.

import { PREMIUM_GUIDE_ITEM } from "@winning/shared/premium/items.js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import FileList from "@/components/premium-materials/FileList";
import UploadField from "@/components/premium-materials/UploadField";

interface Props {
  base: string;
  studentId: string;
  /** 목록을 아직 받지 못했으면 없다. */
  files: PremiumMaterial[] | undefined;
  canEdit: boolean;
}

export default function GuideSection(props: Props) {
  const { base, studentId, files, canEdit } = props;
  return (
    <fieldset className="space-y-2 rounded-sm border p-3">
      <legend className="font-medium">학교 안내문</legend>
      <FileList
        base={base}
        studentId={studentId}
        files={files ?? []}
        canEdit={canEdit}
      />
      {files?.length === 0 ? <p>준비 중</p> : null}
      {canEdit ? (
        <UploadField
          base={base}
          studentId={studentId}
          label="학교 안내문"
          kind="안내문"
          item={PREMIUM_GUIDE_ITEM}
          roundId={null}
        />
      ) : null}
    </fieldset>
  );
}
