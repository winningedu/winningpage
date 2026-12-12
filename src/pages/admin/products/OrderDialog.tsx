import { useState } from "react";
import { flushSync } from "react-dom";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type ProductOrder,
  useProductOrder,
  useTenantOptions,
} from "@/pages/admin/products/api";
import { tenantLabel } from "@/pages/admin/products/display";

type OrderCategory = ProductOrder["categories"][number];

interface OrderDialogProps {
  onClose: () => void;
}

interface MoveButtonsProps {
  label: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
}

function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

// 끝에 닿은 버튼도 초점을 잃지 않게 disabled 대신 aria-disabled 를 쓴다.
function MoveButtons({ label, index, count, onMove }: MoveButtonsProps) {
  const move = (button: HTMLButtonElement, to: number) => {
    if (to < 0 || to >= count) return;
    // 옮긴 행을 먼저 그린 뒤 누른 버튼에 초점을 돌려놓는다. 옮겨진 DOM 은 초점을 잃을 수 있다.
    flushSync(() => onMove(to));
    button.focus();
  };
  return (
    <div className="flex shrink-0 gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="aria-disabled:opacity-50"
        aria-label={`${label} 위로`}
        aria-disabled={index === 0}
        onClick={(event) => move(event.currentTarget, index - 1)}
      >
        위로
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="aria-disabled:opacity-50"
        aria-label={`${label} 아래로`}
        aria-disabled={index === count - 1}
        onClick={(event) => move(event.currentTarget, index + 1)}
      >
        아래로
      </Button>
    </div>
  );
}

// 이용신청 페이지 노출 순서 창(PRD-ORD.1). 거르지 않은 전체를 보여주며, 순서를 바꾸는 곳은 여기뿐이다.
export default function OrderDialog({ onClose }: OrderDialogProps) {
  const query = useProductOrder();
  const [edited, setEdited] = useState<OrderCategory[] | null>(null);
  const categories = edited ?? query.data?.categories ?? [];
  const tenants = useTenantOptions(
    categories.some((category) =>
      category.products.some((product) => product.tenant_id !== null),
    ),
  );
  const labelById = new Map(
    (tenants.data?.items ?? []).map((tenant) => [
      tenant.id,
      tenantLabel(tenant),
    ]),
  );

  const moveCategory = (from: number, to: number) =>
    setEdited(moved(categories, from, to));
  const moveProduct = (key: string, from: number, to: number) =>
    setEdited(
      categories.map((category) =>
        category.key === key
          ? { ...category, products: moved(category.products, from, to) }
          : category,
      ),
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">노출 순서</DialogTitle>
          <DialogDescription>
            이용신청 페이지에 보이는 순서예요. 끌어서 놓거나 위로, 아래로 버튼으로
            바꾼 뒤 저장해 주세요.
          </DialogDescription>
        </DialogHeader>

        {query.isPending ? (
          <p role="status" className="py-8 text-center text-sm">
            순서를 불러오는 중이에요.
          </p>
        ) : query.isError ? (
          <p role="alert" className="py-8 text-center text-sm text-red-600">
            노출 순서를 불러오지 못했어요.
          </p>
        ) : (
          <ol className="flex flex-col gap-4">
            {categories.map((category, categoryIndex) => (
              <li key={category.key} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold break-words">{category.name}</h3>
                  <MoveButtons
                    label={`${category.name} 카테고리`}
                    index={categoryIndex}
                    count={categories.length}
                    onMove={(to) => moveCategory(categoryIndex, to)}
                  />
                </div>
                <ol className="mt-2 flex flex-col gap-1">
                  {category.products.map((product, productIndex) => (
                    <li
                      key={product.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                        <span
                          data-testid="order-product-name"
                          className="break-words"
                        >
                          {product.name}
                        </span>
                        {product.tenant_id !== null &&
                          labelById.has(product.tenant_id) && (
                            <span className="rounded bg-white px-2 py-0.5 text-xs">
                              {labelById.get(product.tenant_id)}
                            </span>
                          )}
                      </div>
                      <MoveButtons
                        label={product.name}
                        index={productIndex}
                        count={category.products.length}
                        onMove={(to) =>
                          moveProduct(category.key, productIndex, to)
                        }
                      />
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            닫기
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
