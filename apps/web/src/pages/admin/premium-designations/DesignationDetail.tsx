import type { DesignationDetail as Detail } from "@winning/shared/premium/designation.js";
import { useState } from "react";
import { Link, useParams } from "react-router";
import {
  useDesignation,
  useReleaseDesignation,
  useRevealContact,
} from "@/pages/admin/premium-designations/api";
import DesignationEditForm from "@/pages/admin/premium-designations/DesignationEditForm";
import DesignationMaterials from "@/pages/admin/premium-designations/DesignationMaterials";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import StatusFlags from "@/pages/admin/premium-designations/StatusFlags";
import AdminPageHeader from "@/pages/admin/shared/AdminPageHeader";
import { toastError } from "@/pages/admin/shared/adminToast";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { ActionButton } from "@/pages/admin/shared/formFields";
import { problemDetail } from "@/pages/admin/shared/problemDetail";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";

function Values({ detail }: { detail: Detail }) {
  const rows = [
    ["학생", detail.studentName ?? "이름 없음"],
    ["프리미엄 기관", detail.tenantName],
    ["기간", `${detail.startDate} ~ ${detail.endDate}`],
    ["시간대", detail.timeZone],
    ["휴대폰", detail.phone ?? "-"],
    ["생년월일", detail.birthDate ?? "-"],
    ["계약 학부모", detail.contractParent?.name ?? "-"],
    ["14세 미만 서면 동의", detail.under14Consent ? "확인" : "-"],
    ["학부모 정보 공유 동의", detail.parentShareConsent ? "동의" : "-"],
  ];
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function DesignationDetail() {
  const { id = "" } = useParams();
  const canEdit = useCanEditSection();
  const { data: detail, error } = useDesignation(id);
  const contact = useRevealContact(id);
  const release = useReleaseDesignation(id);
  const [editing, setEditing] = useState(false);

  function edit() {
    contact.mutate(undefined, {
      onSuccess: () => setEditing(true),
      onError: (e) =>
        toastError(problemDetail(e, "연락처를 불러오지 못했습니다.")),
    });
  }

  async function confirmRelease(version: number) {
    const confirmed = await confirmAdmin({
      title: "프리미엄 지정을 해제할까요?",
      confirmLabel: "해제",
      destructive: true,
    });
    if (!confirmed) return;
    release.mutate(version, {
      onError: (e) => toastError(problemDetail(e, "해제하지 못했습니다.")),
    });
  }

  return (
    <section className="space-y-4">
      <AdminPageHeader
        title="위닝에듀 프리미엄 지정 상세"
        actions={<Link to={PREMIUM_DESIGNATIONS_PATH}>목록</Link>}
      />
      {error ? <p role="alert">지정 기록을 불러오지 못했습니다.</p> : null}
      {release.data ? (
        <output aria-label="해제 결과" className="block rounded-sm border p-3">
          <span className="block font-medium">지정을 해제했습니다.</span>
          {release.data.restoreError ? (
            <span className="block text-destructive">
              이전 소속으로 되돌리지 못했습니다. {release.data.restoreReason}
            </span>
          ) : null}
          {release.data.classNeeded ? (
            <span className="block text-destructive">반 배정 필요</span>
          ) : null}
        </output>
      ) : null}
      {detail ? (
        <>
          <StatusFlags row={detail} />
          {editing && canEdit ? (
            <DesignationEditForm
              detail={detail}
              phone={contact.data?.phone ?? ""}
              onClose={() => setEditing(false)}
            />
          ) : (
            <>
              <Values detail={detail} />
              {canEdit ? (
                <div className="flex gap-2">
                  <ActionButton onClick={edit} disabled={contact.isPending}>
                    수정
                  </ActionButton>
                  {detail.releasedAt === null ? (
                    <ActionButton
                      variant="danger"
                      disabled={release.isPending}
                      onClick={() => confirmRelease(detail.version)}
                    >
                      해제
                    </ActionButton>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
          <DesignationMaterials
            studentId={detail.studentId}
            canEdit={canEdit}
          />
        </>
      ) : null}
    </section>
  );
}
