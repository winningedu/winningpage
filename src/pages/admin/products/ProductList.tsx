import { type FormEvent, useState } from "react";
import { Link } from "react-router";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  type TenantOption,
  useLoadErrorToast,
  useProductList,
  useTenantOptions,
} from "@/pages/admin/products/api";
import CategoryDialog from "@/pages/admin/products/CategoryDialog";
import {
  discountText,
  listName,
  registeredDateText,
  salePriceText,
  statusText,
  tenantLabel,
} from "@/pages/admin/products/display";
import ExportDialog from "@/pages/admin/products/ExportDialog";
import OrderDialog from "@/pages/admin/products/OrderDialog";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import { formatAmount } from "@/pages/admin/shared/formatAmount";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import { AdminTableSkeleton } from "@/pages/admin/shared/skeletons/AdminTableSkeleton";
import { TotalCount } from "@/pages/admin/shared/TotalCount";

type StatusTab = "selling" | "hidden";

// 명세 PRD-01#4 의 칸 순서. 관리하기 칸은 고정 칸이라 따로 그린다.
const LIST_COLUMNS = [
  "추천배지",
  "카테고리",
  "상품명",
  "정상가(원)",
  "할인율",
  "판매가(원)",
  "상태",
  "등록일자",
] as const;
const MONEY_COLUMNS: readonly string[] = ["정상가(원)", "할인율", "판매가(원)"];
const MANAGE_COLUMN = "관리하기";
const LIST_COLUMN_COUNT = LIST_COLUMNS.length + 1;
const ALL_CATEGORY = "전체";

export default function ProductList() {
  const canEdit = useCanEditSection();
  const query = useProductList();
  useLoadErrorToast(query.error);
  // 소속을 지정한 상품이 있을 때만 소속 목록을 읽어 라벨을 만든다(PRD-01#10.1).
  const tenants = useTenantOptions(
    (query.data?.items ?? []).some((product) => product.tenant_id !== null),
  );
  const tenantById = new Map(
    (tenants.data?.items ?? []).map((tenant) => [tenant.id, tenant]),
  );
  // null 이 전체다.
  const [categoryKey, setCategoryKey] = useState<string | null>(null);
  // 입력 중인 글자와 검색버튼이나 Enter 로 적용한 글자(PRD-01#5.2)를 나눈다.
  const [searchInput, setSearchInput] = useState("");
  const [searchText, setSearchText] = useState("");
  const [tab, setTab] = useState<StatusTab>("selling");
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);

  const categories = query.data?.categories ?? [];
  // PRD-01#2.2: 카테고리 옆 수는 판매 중인 상품만 세고 탭과 선택에 따르지 않는다.
  const sellingCount = (key: string) =>
    (query.data?.items ?? []).filter(
      (product) => product.is_active && product.service_key === key,
    ).length;
  const needle = searchText.trim().toLowerCase();
  const inCategory = (query.data?.items ?? []).filter(
    (product) =>
      (categoryKey === null || product.service_key === categoryKey) &&
      (needle === "" ||
        listName(product, query.data?.items ?? [])
          .toLowerCase()
          .includes(needle) ||
        product.name.toLowerCase().includes(needle)),
  );
  const applySearch = (event: FormEvent) => {
    event.preventDefault();
    setSearchText(searchInput);
  };
  const selling = inCategory.filter((product) => product.is_active);
  const hidden = inCategory.filter((product) => !product.is_active);
  const shown = tab === "selling" ? selling : hidden;

  return (
    <div className="flex flex-col items-start gap-6 lg:flex-row">
      <div className="w-full shrink-0 lg:w-56 bg-white px-4 py-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">상품관리</h1>
          {canEdit && query.data && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCategoryDialogOpen(true)}
            >
              추가
            </Button>
          )}
        </div>
        <nav aria-label="카테고리" className="mt-4">
          <ul className="flex flex-col gap-1">
            {query.data &&
              [{ key: null, name: ALL_CATEGORY }, ...categories].map(
                (category) => (
                  <li key={category.key ?? ALL_CATEGORY}>
                    <button
                      type="button"
                      aria-pressed={categoryKey === category.key}
                      onClick={() => setCategoryKey(category.key)}
                      className={cn(
                        "w-full rounded-md border px-3 py-2 text-left text-sm",
                        categoryKey === category.key
                          ? "border-gray-900 bg-muted font-semibold"
                          : "border-transparent hover:bg-muted",
                      )}
                    >
                      {category.key === null
                        ? category.name
                        : `${category.name}(${sellingCount(category.key)})`}
                    </button>
                  </li>
                ),
              )}
          </ul>
        </nav>
      </div>

      <div className="w-full min-w-0 flex-1 bg-white p-6 shadow-sm">
        {query.isPending ? (
          <AdminTableSkeleton
            columns={LIST_COLUMN_COUNT}
            label="상품 목록을 불러오는 중입니다."
          />
        ) : query.isError ? (
          <div
            role="alert"
            className="py-12 text-center text-sm text-destructive"
          >
            상품 목록을 불러오지 못했어요.
          </div>
        ) : (
          <>
            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value as StatusTab)}
            >
              <TabsList variant="line">
                <TabsTrigger value="selling">
                  판매 중({selling.length})
                </TabsTrigger>
                <TabsTrigger value="hidden">숨김({hidden.length})</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="mt-4 flex flex-wrap items-start justify-between gap-2">
              <form
                onSubmit={applySearch}
                className="flex w-full items-center gap-2 sm:w-auto"
              >
                <Input
                  aria-label="상품명 검색"
                  placeholder="상품명으로 검색해 보세요."
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="h-9 w-full sm:w-64"
                />
                <Button type="submit" variant="outline" size="lg">
                  검색
                </Button>
              </form>
              <div className="flex flex-wrap items-start gap-2">
                {canEdit && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => setOrderDialogOpen(true)}
                  >
                    노출 순서
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  onClick={() => setExportDialogOpen(true)}
                >
                  엑셀 다운로드 &gt; 항목 선택
                </Button>
                {canEdit && (
                  <div className="flex flex-col items-stretch gap-1">
                    <Button
                      type="button"
                      size="lg"
                      aria-expanded={registerOpen}
                      onClick={() => setRegisterOpen((open) => !open)}
                    >
                      상품등록
                    </Button>
                    {registerOpen && (
                      <>
                        <Button
                          variant="outline"
                          size="lg"
                          render={
                            <Link to={`${PRODUCTS_PATH}/new`} target="_blank" />
                          }
                        >
                          단일 상품
                        </Button>
                        <Button
                          variant="outline"
                          size="lg"
                          render={
                            <Link
                              to={`${PRODUCTS_PATH}/new-package`}
                              target="_blank"
                            />
                          }
                        >
                          패키지 상품
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            {needle !== "" && (
              <p role="status" className="sr-only">
                검색 결과 {inCategory.length}개
              </p>
            )}

            <div className="mt-4">
              <TotalCount count={shown.length} />
            </div>

            <AdminTableFrame label="상품 목록" className="min-w-240">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {LIST_COLUMNS.map((name) => (
                    <TableHead
                      scope="col"
                      key={name}
                      className={cn(
                        "px-3 py-3 text-left font-semibold whitespace-normal",
                        MONEY_COLUMNS.includes(name) &&
                          "text-right tabular-nums",
                      )}
                    >
                      {name}
                    </TableHead>
                  ))}
                  <TableHead
                    scope="col"
                    className="sticky right-0 w-28 bg-background px-3 py-3 text-center font-semibold whitespace-normal"
                  >
                    {MANAGE_COLUMN}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={LIST_COLUMN_COUNT}
                      className="py-12 text-center text-muted-foreground whitespace-normal"
                    >
                      {needle === ""
                        ? "등록된 상품이 없습니다."
                        : "검색 결과가 없습니다."}
                    </TableCell>
                  </TableRow>
                ) : (
                  shown.map((product) => (
                    <TableRow
                      key={product.id}
                      className="group border-gray-100 hover:bg-muted"
                    >
                      <TableCell className="px-3 py-3">
                        {product.is_recommended ? "ON" : "OFF"}
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-normal">
                        {product.service_name}
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-normal">
                        {listName(product, query.data?.items ?? [])}
                        {product.tenant_id !== null &&
                          tenantById.has(product.tenant_id) && (
                            <span className="ml-2 rounded bg-gray-100 px-2 py-0.5 text-xs">
                              {tenantLabel(
                                tenantById.get(
                                  product.tenant_id,
                                ) as TenantOption,
                              )}
                            </span>
                          )}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                        {formatAmount(product.list_price)}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                        {discountText(product.list_price, product.price)}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                        {salePriceText(product.list_price, product.price)}
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap">
                        <Badge variant="outline">
                          {statusText(product.is_active, product.is_orderable)}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-3 py-3 whitespace-nowrap tabular-nums">
                        {registeredDateText(product.created_at)}
                      </TableCell>
                      <TableCell className="sticky right-0 bg-background px-3 py-3 text-center group-hover:bg-muted">
                        {canEdit && (
                          <Button
                            variant="link"
                            size="sm"
                            render={
                              <Link
                                to={`${PRODUCTS_PATH}/${product.id}/edit`}
                              />
                            }
                          >
                            수정
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </AdminTableFrame>
          </>
        )}
      </div>
      {exportDialogOpen && (
        <ExportDialog
          products={shown}
          onClose={() => setExportDialogOpen(false)}
        />
      )}
      {orderDialogOpen && (
        <OrderDialog onClose={() => setOrderDialogOpen(false)} />
      )}
      {categoryDialogOpen && query.data && (
        <CategoryDialog
          categories={query.data.categories}
          onClose={() => setCategoryDialogOpen(false)}
        />
      )}
    </div>
  );
}
