import { useQuery } from "@tanstack/react-query";
import type { ContractTenantOptions } from "@winning/shared/tenants/contract.js";
import { useEffect, useRef, useState } from "react";
import {
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router";
import { AlertDialogContentBox } from "@/components/DialogContentBox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/context/AuthProvider";
import { adminPermissionsQueryOptions } from "@/lib/adminPermissions";
import { ApiError } from "@/lib/http/client";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import {
  ActionButton,
  Field,
  Select,
  TextInput,
} from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminLineSkeleton } from "@/pages/admin/shared/skeletons/AdminLineSkeleton";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { deletionDdayText, tenantToday } from "@/pages/admin/tenants/contract";
import {
  type PurgeResult,
  useContractTenants,
  useMemberPurge,
  usePurgePreview,
} from "@/pages/admin/tenants/purgeQueries";

// ---------------------------------------------------------------------------
// 계약 종료 회원 삭제(사 #162, #176, 결정 102.1, 102.3, 102.4). 기관을 고르면 미리보기(가린 이름, 학년, 반, 번호,
// 유료 전환 보호 표시)를 읽는다. 삭제는 고른 학생 번호만 서버에 보내고, 서버가 실행 때 보호를 다시 본다.
// ---------------------------------------------------------------------------

const errorText = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.detail : fallback;

// 미리보기 학생 표의 열 수(선택, 이름, 학년, 반, 번호, 구분). 스켈레톤 열 수가 된다.
const PREVIEW_COLUMN_COUNT = 6;

// 고른 기관은 주소(:tenantId)에 둔다. 없으면 기관만 고르는 화면이다.
export default function MemberPurgeAdmin() {
  // 이동은 스플랫 앞까지의 경로 기준이다. 하위 라우트 안에서 "."는 스플랫까지 포함한다.
  const { pathname } = useLocation();
  const { "*": rest = "" } = useParams();
  const base = pathname
    .slice(0, pathname.length - rest.length)
    .replace(/\/+$/, "");
  return (
    <Routes>
      <Route index element={<PurgeScreen base={base} />} />
      <Route path=":tenantId" element={<PurgeScreen base={base} />} />
    </Routes>
  );
}

function PurgeScreen({ base }: { base: string }) {
  const { tenantId = "" } = useParams();
  const navigate = useNavigate();
  const tenantsQuery = useContractTenants();
  const tenants = tenantsQuery.data ?? [];

  function choose(id: string) {
    navigate(id ? `${base}/${id}` : base);
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">계약 종료 회원 삭제</h1>
      <div className="mb-6 max-w-sm bg-white p-6 shadow-sm">
        <Field label="기관">
          {tenantsQuery.isPending ? (
            <AdminLineSkeleton
              className="h-10 w-64"
              label="기관 목록을 불러오는 중입니다."
            />
          ) : (
            <Select value={tenantId} onChange={choose}>
              <option value="">기관을 고르세요</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name} ({tenant.code})
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {tenantsQuery.error && (
        <div role="alert" className="mb-4 text-sm font-medium text-red-600">
          기관 목록을 불러오지 못했어요.
        </div>
      )}
      {/* 기관을 바꾸면 선택, 결과, 확인창 상태를 새로 시작한다. */}
      {tenantId && (
        <PurgePanel key={tenantId} tenantId={tenantId} tenants={tenants} />
      )}
    </div>
  );
}

function PurgePanel({
  tenantId,
  tenants,
}: {
  tenantId: string;
  tenants: ContractTenantOptions["items"];
}) {
  const previewQuery = usePurgePreview(tenantId || undefined);
  const preview = previewQuery.data ?? null;
  const purge = useMemberPurge();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [result, setResult] = useState<PurgeResult | null>(null);
  const running = purge.isPending;
  const cancelRef = useRef<HTMLButtonElement>(null);
  // 서버도 tenants edit 권한을 본다. 읽는 중이거나 못 읽었으면 막아 둔다(fail-closed).
  const { userId } = useAuth();
  const { data: access } = useQuery({
    ...adminPermissionsQueryOptions(userId ?? ""),
    enabled: !!userId,
  });
  const canEdit = access?.permissions.get("tenants") === "edit";
  const canEditSection = useCanEditSection();

  // 미리보기가 새로 오면(처음, 삭제 뒤 다시 읽기) 유료 전환이 아닌 학생을 기본으로 고른다.
  useEffect(() => {
    if (!preview) return;
    setSelected(
      new Set(preview.students.filter((s) => !s.protected).map((s) => s.id)),
    );
  }, [preview]);

  const error = purge.error
    ? errorText(purge.error, "삭제하지 못했어요.")
    : previewQuery.error
      ? errorText(previewQuery.error, "미리보기를 불러오지 못했어요.")
      : "";

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const tenantName = tenants.find((t) => t.id === tenantId)?.name ?? "";

  async function run() {
    if (running) return;
    setResult(null);
    try {
      setResult(
        await purge.mutateAsync({ tenantId, targetIds: [...selected] }),
      );
    } catch {
      // 실패 안내는 purge.error 로 보인다.
    }
    setConfirming(false);
    setTypedName("");
  }

  // 삭제 가능일(유예 종료 다음 날)이 되기 전, 또는 유예 종료일을 모르면 실행할 수 없다.
  const deletable = preview?.dDay != null && preview.dDay <= 0;

  const selectedTenant = tenants.find((t) => t.id === tenantId);
  const ddayText =
    preview && selectedTenant
      ? deletionDdayText({
          contractEnd: preview.contractEnd,
          graceEnds: preview.graceEnd,
          defaultGraceDays: null,
          today: tenantToday(selectedTenant.time_zone),
        })
      : null;

  return (
    <>
      {error && (
        <div role="alert" className="mb-4 text-sm font-medium text-red-600">
          {error}
        </div>
      )}
      {result && (
        <div role="status" className="mb-4 text-sm font-medium text-green-700">
          {`삭제 ${result.deleted}명, 제외(유료 전환) ${result.excluded}명, 제외(직접) ${result.skipped}명`}
        </div>
      )}
      {result && result.notProcessed > 0 && (
        <div role="alert" className="mb-4 text-sm font-medium text-red-600">
          {`처리하지 못한 학생 ${result.notProcessed}명, 잠시 뒤 다시 실행해 주세요`}
        </div>
      )}
      {confirming && (
        // 삭제 중에는 Esc 와 취소를 모두 막는다(서버 삭제는 멈추지 않으므로 화면만
        // 닫히면 결과를 놓친다). 바깥 누름은 AlertDialog 가 기본으로 무시한다.
        // eventDetails.cancel(): Base UI 1.9 onOpenChange 취소 API
        <AlertDialog
          open
          onOpenChange={(_open, eventDetails) => {
            if (running) {
              eventDetails.cancel();
              return;
            }
            setConfirming(false);
            setTypedName("");
          }}
        >
          <AlertDialogContentBox
            className="data-[size=default]:sm:max-w-md"
            initialFocus={cancelRef}
          >
            <AlertDialogHeader>
              <AlertDialogTitle className="text-lg font-semibold">
                계약 종료 회원 삭제 확인
              </AlertDialogTitle>
              <AlertDialogDescription className="font-semibold text-red-600">
                {`삭제한 회원정보는 되돌릴 수 없어요. ${selected.size}명을 삭제할까요?`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field label="기관 이름 입력">
              <TextInput
                value={typedName}
                onChange={setTypedName}
                placeholder={tenantName}
              />
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel ref={cancelRef} size="lg" disabled={running}>
                취소
              </AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                size="lg"
                disabled={!tenantName || typedName !== tenantName || running}
                onClick={run}
              >
                삭제
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContentBox>
        </AlertDialog>
      )}
      {previewQuery.isPending && (
        <AdminTableSkeleton
          columns={PREVIEW_COLUMN_COUNT}
          rows={5}
          label="삭제 대상 미리보기를 불러오는 중입니다."
        />
      )}
      {preview && (
        <div className="bg-white p-6 shadow-sm">
          <dl className="mb-4 flex flex-wrap gap-8 text-sm">
            <div>
              <dt className="text-xs font-semibold text-gray-500">
                계약 종료일
              </dt>
              <dd className="font-medium">{preview.contractEnd ?? "-"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-gray-500">
                유예 종료일
              </dt>
              <dd className="font-medium">{preview.graceEnd ?? "-"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-gray-500">
                삭제 가능일
              </dt>
              <dd className="font-medium">{ddayText ?? "-"}</dd>
            </div>
          </dl>
          {canEditSection && (
            <div className="mb-4">
              <ActionButton
                variant="danger"
                disabled={selected.size === 0 || !deletable || !canEdit}
                onClick={() => setConfirming(true)}
              >
                삭제 실행
              </ActionButton>
            </div>
          )}
          <AdminTableFrame
            label="삭제 대상 미리보기"
            className="min-w-[40rem] border-collapse"
          >
            <TableHeader>
              <TableRow className="border-y border-gray-300 hover:bg-transparent">
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  선택
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  이름
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  학년
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  반
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  번호
                </TableHead>
                <TableHead
                  scope="col"
                  className="whitespace-normal px-3 py-3 text-left font-semibold"
                >
                  구분
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.students.map((student) => (
                <TableRow key={student.id} className="border-b border-gray-100">
                  <TableCell className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`${student.name} 선택`}
                      checked={selected.has(student.id)}
                      disabled={student.protected}
                      onChange={() => toggle(student.id)}
                      className="accent-primary"
                    />
                  </TableCell>
                  <TableCell className="px-3 py-3 font-medium">
                    {student.name}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {student.grade ?? "-"}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {student.classLabel ?? "-"}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {student.number ?? "-"}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {student.protected ? "제외(유료 전환)" : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTableFrame>
        </div>
      )}
    </>
  );
}
