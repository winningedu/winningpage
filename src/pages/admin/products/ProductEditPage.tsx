import { Link, useParams } from "react-router";
import { useProductList } from "@/pages/admin/products/api";
import { PackageForm } from "@/pages/admin/products/PackageFormPage";
import ProductForm from "@/pages/admin/products/ProductForm";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";

// 상품 수정(PRD-03, PRD-01#11). 등록 화면과 같은 폼에 저장 값을 채워 연다. 상품은 목록 조회 결과에서 읽는다.
export default function ProductEditPage() {
  const { id } = useParams();
  const query = useProductList();

  if (query.isPending) {
    return <p className="bg-white p-6 text-sm shadow-sm">불러오는 중입니다.</p>;
  }
  if (query.isError) {
    return (
      <p role="alert" className="bg-white p-6 text-sm text-red-600 shadow-sm">
        상품을 불러오지 못했어요.
      </p>
    );
  }
  const product = query.data.items.find((item) => item.id === id);
  if (!product) {
    return (
      <div className="bg-white p-6 text-sm shadow-sm">
        <p>수정할 수 있는 상품이 아니에요.</p>
        <Link className="mt-3 inline-block underline" to={PRODUCTS_PATH}>
          목록으로
        </Link>
      </div>
    );
  }
  // 패키지 상품은 패키지 상품 등록 화면에 저장 값을 채워 연다(PRD-01#11).
  if (product.is_bundle) {
    return (
      <PackageForm
        key={product.id}
        categories={query.data.categories}
        items={query.data.items}
        product={product}
      />
    );
  }
  return (
    <ProductForm
      key={product.id}
      categories={query.data.categories}
      product={product}
    />
  );
}
