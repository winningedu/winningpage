import type { TermForm } from "@/pages/admin/premium-designations/types";

export const EMPTY_TERM: TermForm = {
  startDate: "",
  endDate: "",
  timeZone: "",
  phone: "",
  birthDate: "",
  contractParentId: "",
  under14Consent: false,
  parentShareConsent: false,
};

/** 학생마다 다른 칸. 학생을 다시 고르면 이 값으로 되돌린다. */
export const EMPTY_STUDENT_FIELDS = {
  phone: "",
  birthDate: "",
  contractParentId: "",
  under14Consent: false,
  parentShareConsent: false,
};

export function isTermComplete(form: TermForm): boolean {
  return (
    form.startDate !== "" &&
    form.endDate !== "" &&
    form.endDate >= form.startDate &&
    form.timeZone !== "" &&
    form.phone.trim() !== ""
  );
}

export function termBody(form: TermForm) {
  return {
    ...form,
    phone: form.phone.trim(),
    birthDate: form.birthDate || null,
    contractParentId: form.contractParentId || null,
  };
}
