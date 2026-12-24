// 본사 지정 상세의 자료함, 회차 만들기, 옵션 등록(MTR-004, RPT-001~007, ADM-009, ADM-011).

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import {
  BASE,
  item,
  PATH,
  renderDesignations,
} from "@/pages/admin/premium-designations/testKit";
import { on, resetApi } from "@/pages/admin/shared/fakeApi";

const STUDENT = item.studentId;
const MATERIALS = "admin/premium-materials";
const SUMMARY = `${BASE}/students/${STUDENT}/summary`;
const detail = {
  ...item,
  phone: null,
  birthDate: null,
  under14Consent: false,
  parentShareConsent: false,
  contractParent: null,
};

// 회차를 만든 것만 roundId 와 status 를 준다. 키는 "항목:회차" 다.
function summary(schoolYear: number, made: Record<string, object> = {}) {
  return {
    schoolYear,
    items: PREMIUM_ITEMS.map(({ item: name, rounds }) => ({
      item: name,
      rounds: rounds.map((_, index) => ({
        round: index + 1,
        roundId: null,
        status: null,
        materialCount: 0,
        lastUploadedAt: null,
        ...made[`${name}:${index + 1}`],
      })),
    })),
  };
}

const ROUND = "11111111-1111-4111-8111-111111111111";
const made = {
  "내신결과 상담:1": {
    roundId: ROUND,
    status: "등록",
    materialCount: 1,
    lastUploadedAt: "2026-05-10T03:00:00.000Z",
  },
  "수시면접:1": {
    roundId: "22222222-2222-4222-8222-222222222222",
    status: "등록",
  },
};
const material = {
  id: "m1",
  kind: "정기",
  item: "내신결과 상담",
  roundId: ROUND,
  round: 1,
  fileName: "중간고사.pdf",
  sizeBytes: 1024,
  format: "pdf",
  createdAt: "2026-05-10T03:00:00.000Z",
};

function open(canEdit = true) {
  return renderDesignations(`${PATH}/d1`, canEdit);
}
const group = (name: string) => screen.findByRole("group", { name });

beforeEach(() => {
  resetApi();
  on("GET", `${BASE}/d1`, detail);
  on("GET", SUMMARY, summary(2026, made));
  on("GET", `${MATERIALS}?studentId=${STUDENT}`, { items: [material] });
});
afterEach(() => {
  cleanup();
  toast.close();
});

test("항목마다 회차 이름, 날짜, 자료 수를 보이고 자료가 없으면 준비 중이다", async () => {
  open();
  const first = await group("1학기 중간고사 결과 상담");
  expect(first).toHaveTextContent("자료 1개");
  expect(first).toHaveTextContent("2026-05-10");
  expect(await within(first).findByText("중간고사.pdf")).toBeInTheDocument();
  expect(await group("1학기 기말고사 결과 상담")).toHaveTextContent("준비 중");
  expect(await group("연간 성장결과")).toHaveTextContent("준비 중");
  expect(screen.getByText("2026학년도")).toBeInTheDocument();
});

test("옵션마다 신청 여부를 보인다", async () => {
  open();
  expect(await group("수시면접")).toHaveTextContent("신청함");
  expect(await group("미술활동보고서")).toHaveTextContent("신청 안 함");
});

test("올리는 화면에 학생부와 바이러스 검사 경고가 늘 보인다", async () => {
  open();
  expect(
    await screen.findByText(
      "학교생활기록부(학생부)는 학생이나 학부모가 동의해도 올릴 수 없습니다",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "바이러스 검사를 하지 않아요. 백신으로 확인한 파일만 올려 주세요",
    ),
  ).toBeInTheDocument();
});

test("내려받기는 누를 때 받은 주소로 내려받는다", async () => {
  on("GET", `${MATERIALS}/m1/download`, { url: "https://files.test/x" });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  open();
  fireEvent.click(await screen.findByRole("button", { name: "내려받기" }));
  await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect((click.mock.contexts[0] as HTMLAnchorElement).href).toBe(
    "https://files.test/x",
  );
  click.mockRestore();
});
