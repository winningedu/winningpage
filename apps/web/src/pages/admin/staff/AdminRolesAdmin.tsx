import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { DEFAULT_PAGE_SIZE } from "@winning/shared/common/pagination.js";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router";
import { AlertDialogContentBox } from "@/components/DialogContentBox";
import Pager from "@/components/Pager";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useListPage, useListParams } from "@/hooks/useServerList";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { reportAdminError } from "@/pages/admin/shared/adminErrors";
import { toastWarning } from "@/pages/admin/shared/adminToast";
import {
  ActionButton,
  Field,
  TextInput,
} from "@/pages/admin/shared/formFields";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { useKeywordParam } from "@/pages/admin/shared/useKeywordParam";
import {
  deleteRole,
  fetchRoles,
  type RoleWithPermissions,
  roleKeys,
} from "@/pages/admin/staff/api";
import { RoleEditorRoute } from "@/pages/admin/staff/RoleEditor";

interface AdminRolesAdminProps {
  config: { title: string; searchPlaceholder: string; [key: string]: unknown };
}

interface RoleDeleteDialogProps {
  name: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

// ---------------------------------------------------------------------------
// 관리자 권한 관리(adminRoles): 권한 묶음 CRUD.
//
// 와이어프레임(Figma 4572:7229 / 4572:7246):
//   목록  번호 | 권한 묶음 이름 | 포함 메뉴 | 관리(수정, 삭제) + 검색 + 등록하기
//   편집  권한 묶음 이름 + 메뉴 선택(대분류 | 소분류 | 세부메뉴 x 권한) + 저장, 취소
//
// 목록, 등록(new), 편집(:roleId)은 각각 /admin/adminRoles 아래 주소를 가진다
// (새로고침과 뒤로가기가 그대로 동작). 편집 화면은 RoleEditor.tsx 에 있다.
// ---------------------------------------------------------------------------

const ROLES_PATH = "/admin/adminRoles";

export default function AdminRolesAdmin({ config }: AdminRolesAdminProps) {
  return (
    <Routes>
      <Route index element={<RoleList config={config} />} />
      <Route path="new" element={<RoleEditorRoute config={config} />} />
      <Route path=":roleId" element={<RoleEditorRoute config={config} />} />
      <Route path="*" element={<Navigate to={ROLES_PATH} replace />} />
    </Routes>
  );
}

function RoleList({ config }: AdminRolesAdminProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useKeywordParam();
  const [deleting, setDeleting] = useState<RoleWithPermissions | null>(null);

  const params = useListParams();
  const { page, q, setPage } = params;
  const list = useQuery({
    queryKey: [...roleKeys.list, { page, q }],
    queryFn: ({ signal }) => fetchRoles(signal, { page, q }),
    placeholderData: keepPreviousData,
  });
  const rowsPage = useListPage(list, params);
  const totalPages = Math.ceil((list.data?.total ?? 0) / DEFAULT_PAGE_SIZE);
  const roles = list.data?.items ?? [];
  const resources = list.data?.resources ?? [];

  useEffect(() => {
    if (list.error) reportAdminError(`${config.title} 조회 실패`, list.error);
  }, [list.error, config.title]);

  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      deleteRole(id, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: roleKeys.all }),
    onError: (error) => reportAdminError("삭제 실패", error),
  });

  function removeRole(role: RoleWithPermissions) {
    if (role.is_system) {
      toastWarning(
        "기본 권한 묶음은 삭제할 수 없습니다.",
        "이 묶음을 지우면 되돌릴 수단이 없습니다.",
      );
      return;
    }
    setDeleting(role);
  }

  return (
    <div>
      <div className="mb-6 bg-white px-6 py-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => list.refetch()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            초기화
          </Button>

          <div className="flex items-center gap-2">
            <div className="flex items-center">
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={config.searchPlaceholder}
                aria-label="권한 묶음 검색"
                className="h-9 w-70 font-medium"
              />
            </div>
            <ActionButton onClick={() => navigate(`${ROLES_PATH}/new`)}>
              <Plus size={14} aria-hidden="true" />
              등록하기
            </ActionButton>
          </div>
        </div>

        <h1 className="mt-4 text-xl font-semibold">{config.title}</h1>
      </div>

      {list.isPending ? (
        <div className="bg-white shadow-sm">
          <AdminTableSkeleton
            columns={4}
            label="권한 묶음 목록을 불러오는 중"
          />
        </div>
      ) : list.isError && !list.data ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 bg-white px-4 py-12 text-center text-sm text-destructive shadow-sm"
        >
          <p>목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => list.refetch()}
          >
            다시 시도
          </Button>
        </div>
      ) : (
        <div
          className={`bg-white shadow-sm ${list.isPlaceholderData ? "opacity-50" : ""}`}
        >
          <AdminTableFrame label="권한 묶음 목록" className="min-w-205">
            <TableHeader>
              <TableRow className="bg-muted hover:bg-transparent">
                {[
                  ["번호", "w-16"],
                  ["권한 묶음 이름", ""],
                  ["포함 메뉴", ""],
                  [
                    "관리",
                    "sticky right-0 w-32 border-l border-gray-200 bg-muted",
                  ],
                ].map(([label, width]) => (
                  <TableHead
                    key={label}
                    scope="col"
                    className={`${width} px-4 py-3 font-semibold whitespace-normal`}
                  >
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map((role, index) => {
                const keys = role.permissions.map((item) => item.resourceKey);
                const names = keys
                  .map(
                    (key) => resources.find((r) => r.key === key)?.label || key,
                  )
                  .slice(0, 2);

                return (
                  <TableRow key={role.id}>
                    <TableCell className="px-4 py-3">
                      {(rowsPage - 1) * DEFAULT_PAGE_SIZE + index + 1}
                    </TableCell>
                    <TableCell className="px-4 py-3 whitespace-normal">
                      {role.name}
                      {role.is_super && (
                        <Badge
                          variant="outline"
                          className="ml-2 border-primary text-primary"
                        >
                          최고 관리자
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3 whitespace-normal text-muted-foreground">
                      {role.is_super
                        ? "전체 메뉴 (자동 포함)"
                        : keys.length === 0
                          ? "없음"
                          : `${names.join(", ")}${keys.length > names.length ? ` 외 ${keys.length - names.length}개` : ""}`}
                    </TableCell>
                    <TableCell className="sticky right-0 border-l border-gray-100 bg-white px-4 py-3">
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`${ROLES_PATH}/${role.id}`)}
                        >
                          수정
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => removeRole(role)}
                          disabled={role.is_system || remove.isPending}
                          aria-label={
                            role.is_system
                              ? "기본 묶음은 삭제할 수 없습니다"
                              : "삭제"
                          }
                          title={
                            role.is_system
                              ? "기본 묶음은 삭제할 수 없습니다"
                              : "삭제"
                          }
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {roles.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={4}
                    className="px-4 py-12 text-center text-muted-foreground"
                  >
                    권한 묶음이 없습니다.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </AdminTableFrame>
          <Pager page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}

      {deleting && (
        <RoleDeleteDialog
          key={deleting.id}
          name={deleting.name}
          onCancel={() => setDeleting(null)}
          onConfirm={(reason) => {
            setDeleting(null);
            remove.mutate({ id: deleting.id, reason });
          }}
        />
      )}
    </div>
  );
}

// 삭제는 변경 사유를 받아야 해서 공용 확인창(confirmAdmin) 대신 자기 창을 띄운다.
function RoleDeleteDialog({
  name,
  onCancel,
  onConfirm,
}: RoleDeleteDialogProps) {
  const [reason, setReason] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContentBox initialFocus={cancelRef}>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">
            {`'${name}' 묶음을 삭제합니다.`}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            이 묶음을 쓰던 관리자는 권한이 사라져 아무 메뉴도 보이지 않게
            됩니다. 계속하시겠습니까?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Field label="변경 사유">
          <TextInput value={reason} onChange={setReason} />
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel ref={cancelRef}>취소</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!reason.trim()}
            onClick={() => onConfirm(reason.trim())}
          >
            삭제
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContentBox>
    </AlertDialog>
  );
}
