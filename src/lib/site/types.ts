export interface ServiceProduct {
  id: string;
  name: string;
  listPrice: number | null | undefined;
  price: number | null | undefined;
  badge: string | null | undefined;
  recommended: boolean;
  isOrderable: boolean;
  tenantId: string | null | undefined;
  saleEndsAt: string | null | undefined;
}

export type AddonProduct = ServiceProduct & {
  serviceKey: string;
  serviceName: string;
};

export interface ServiceGroup {
  key: string;
  name: string;
  desc: string;
  order: number;
  products: ServiceProduct[];
}
