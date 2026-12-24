import { useProductList } from "@/pages/admin/products/api";
import PackageForm from "@/pages/admin/products/PackageForm";

// 패키지 상품 등록(PRD-04). 카테고리 선택지는 목록 조회 결과에서 읽는다.
export default function PackageFormPage() {
  const query = useProductList();

  if (query.isPending) {
    return <p className="bg-white p-6 text-sm shadow-sm">불러오는 중입니다.</p>;
  }
  if (query.isError) {
    return (
      <p role="alert" className="bg-white p-6 text-sm text-red-600 shadow-sm">
        카테고리를 불러오지 못했어요.
      </p>
    );
  }
  return (
    <PackageForm categories={query.data.categories} items={query.data.items} />
  );
}
