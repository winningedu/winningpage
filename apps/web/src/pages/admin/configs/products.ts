// products: custom:true 도메인 컴포넌트(ProductAdmin) 전용. config 형태만 선언하고 customComponentKey 로만 연결한다.
interface ProductsCustomConfig {
  title: string;
  custom: true;
  customComponentKey: string;
  searchPlaceholder: string;
}

export const productsConfigs: Record<string, ProductsCustomConfig> = {
  products: {
    title: "상품관리",
    custom: true,
    customComponentKey: "products",
    searchPlaceholder: "",
  },
};
