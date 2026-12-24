import { Navigate, Route, Routes } from "react-router";
import PackageFormPage from "@/pages/admin/products/PackageFormPage";
import ProductCreatePage from "@/pages/admin/products/ProductCreatePage";
import ProductEditPage from "@/pages/admin/products/ProductEditPage";
import ProductList from "@/pages/admin/products/ProductList";
import { PRODUCTS_PATH } from "@/pages/admin/products/paths";

// 어드민 "상품관리". 화면마다 주소가 있어 새로고침과 뒤로가기가 그대로 동작한다.
// 섹션 라우트가 products/* 라 아래 Routes 가 나머지 경로를 맡는다.
export default function ProductAdmin() {
  return (
    <Routes>
      <Route index element={<ProductList />} />
      <Route path="new" element={<ProductCreatePage />} />
      <Route path="new-package" element={<PackageFormPage />} />
      <Route path=":id/edit" element={<ProductEditPage />} />
      <Route path="*" element={<Navigate to={PRODUCTS_PATH} replace />} />
    </Routes>
  );
}
