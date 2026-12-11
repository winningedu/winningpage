export interface CouponRow {
  id: string;
  title: string;
  discount: number;
  minAmount: number;
  validUntil: string | null;
  isActive: boolean;
  eligible: boolean;
  reason: string | null;
  ownerIsStudent: boolean | null;
  stackable: boolean;
}
