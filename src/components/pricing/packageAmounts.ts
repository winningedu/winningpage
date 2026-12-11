import {
  formatBundleQuantity,
  PROGRAM_KEY_LABELS,
  useBundleItems,
} from "@/components/mypage/bundleComposition";
import type { PackageGroup } from "@/components/pricing/types";

interface PackageCartLine {
  productId: string | null;
  name: string;
}

/**
 * 결제 줄 가운데 패키지의 구성을 읽는다. 구성이 없는 상품은 빠진다.
 * 주문 번호를 넘기면 그 주문에 저장한 구성을, 아니면 지금 구성을 읽는다.
 */
export function usePackageAmounts(lines: PackageCartLine[], orderId?: string) {
  const { items, isError } = useBundleItems(
    lines.map((line) => line.productId),
    orderId,
  );

  const packages = lines.flatMap(({ productId, name }): PackageGroup[] => {
    const parts = items.filter((item) => item.product_id === productId);
    if (!productId || parts.length === 0) return [];
    return [
      {
        productId,
        name,
        components: parts.map((part) => ({
          label: PROGRAM_KEY_LABELS[part.program_key] ?? part.program_key,
          quantity: formatBundleQuantity(
            part.session_quota,
            part.duration_months,
          ),
          listPrice: part.list_price,
        })),
        componentTotal: parts.reduce((sum, part) => sum + part.list_price, 0),
      },
    ];
  });

  return { packages, isError };
}
