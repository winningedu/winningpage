// 지정 상세. 연락처 열람 시점, 수정, version 충돌, 닫힌 지정, 해제 결과.

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const PARENT = "3f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const URL = `${BASE}/d1`;
const detail = {
  ...item,
  phone: "010-****-1234",
  birthDate: "2010-05-05",
  under14Consent: false,
  parentShareConsent: false,
  contractParent: null,
};
const released = { ...detail, releasedAt: "2026-12-01T00:00:00Z" };

function open(data: object = detail, canEdit = true) {
  on("GET", URL, data);
  on("GET", `${BASE}/students/${item.studentId}/summary`, {
    schoolYear: 2026,
    items: [],
  });
  on("GET", `admin/premium-materials?studentId=${item.studentId}`, {
    items: [],
  });
  on("GET", `${URL}/contact`, { phone: "01012341234" });
  on("GET", `${BASE}/students/${item.studentId}/parents`, {
    items: [{ id: PARENT, name: "김부모", phone: null }],
    total: 1,
  });
  return renderDesignations(`${PATH}/d1`, canEdit);
}

const click = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name }));
const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const startEdit = async () => {
  await click("수정");
  await screen.findByLabelText("휴대폰");
};

beforeEach(() => resetApi());
afterEach(() => {
  cleanup();
  toast.close();
});

test("원문 휴대폰은 수정을 누를 때만 부르고, 저장에는 읽은 version 을 보낸다", async () => {
  on("PUT", URL, { version: 4 });
  open();
  await screen.findByText("010-****-1234");
  expect(callsTo("GET", `${URL}/contact`)).toHaveLength(0);

  await startEdit();
  expect(callsTo("GET", `${URL}/contact`)).toHaveLength(1);
  expect(screen.getByLabelText("휴대폰")).toHaveValue("01012341234");
  // 시작 전 지정의 시간대는 바꿀 수 있다. 시작했는지는 DB 가 판정해 거절한다.
  expect(screen.getByLabelText("시간대")).toBeEnabled();
  fill("시간대", "Asia/Tokyo");
  fill("종료일", "2027-03-31");
  await click("저장");

  await waitFor(() => expect(callsTo("PUT", URL)).toHaveLength(1));
  expect(callsTo("PUT", URL)[0]?.options.json).toEqual({
    version: 3,
    startDate: "2026-03-01",
    endDate: "2027-03-31",
    timeZone: "Asia/Tokyo",
    phone: "01012341234",
    birthDate: "2010-05-05",
    contractParentId: null,
    under14Consent: false,
    parentShareConsent: false,
  });
  await waitFor(() => expect(screen.queryByLabelText("휴대폰")).toBeNull());
});

test("409 면 안내하고 입력을 닫은 뒤 최신 값을 다시 읽는다", async () => {
  on("PUT", URL, () => {
    throw new FakeApiError(
      409,
      "VERSION_CONFLICT",
      "다른 사람이 먼저 바꿨습니다.",
    );
  });
  open();
  await startEdit();
  on("GET", URL, { ...detail, version: 4, endDate: "2027-06-30" });
  await click("저장");

  expect(
    (await screen.findAllByText("다른 사람이 먼저 바꿨습니다."))[0],
  ).toBeInTheDocument();
  expect(await screen.findByText(/2027-06-30/)).toBeInTheDocument();
  expect(screen.queryByLabelText("휴대폰")).toBeNull();
});

test.each([
  ["PREMIUM_CHANGE_NOT_ALLOWED", "시작한 지정의 시간대는 바꿀 수 없습니다."],
  ["PREMIUM_PARENT_NOT_LINKED", "승인된 연결의 학부모만 고를 수 있습니다."],
])(
  "409 %s 는 안내하고 입력을 남기며 다시 읽지 않는다",
  async (code, message) => {
    on("PUT", URL, () => {
      throw new FakeApiError(409, code, message);
    });
    open();
    await startEdit();
    fill("종료일", "2027-03-31");
    await click("저장");

    expect((await screen.findAllByText(message))[0]).toBeInTheDocument();
    expect(screen.getByLabelText("종료일")).toHaveValue("2027-03-31");
    expect(callsTo("GET", URL)).toHaveLength(1);
  },
);

test("수정 창에서 학부모 목록을 못 읽으면 알린다", async () => {
  open();
  on("GET", `${BASE}/students/${item.studentId}/parents`, () => {
    throw new FakeApiError(500, "INTERNAL_ERROR");
  });
  await startEdit();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "학부모를 불러오지 못했습니다.",
  );
});

test("닫힌 지정은 계약 학부모와 선택 동의만 바꾸고 나머지는 저장된 값을 보낸다", async () => {
  on("PUT", URL, { version: 4 });
  open(released);
  await startEdit();
  for (const label of ["시작일", "종료일", "시간대", "휴대폰", /생년월일/]) {
    expect(screen.getByLabelText(label)).toBeDisabled();
  }
  expect(screen.getByLabelText("14세 미만 서면 동의 확인")).toBeDisabled();
  expect(screen.queryByRole("button", { name: "해제" })).toBeNull();
  await screen.findByRole("option", { name: "김부모" });
  fill(/계약 학부모/, PARENT);
  fireEvent.click(screen.getByLabelText("학부모 정보 공유 동의(선택)"));
  await click("저장");

  await waitFor(() => expect(callsTo("PUT", URL)).toHaveLength(1));
  expect(callsTo("PUT", URL)[0]?.options.json).toMatchObject({
    startDate: "2026-03-01",
    phone: "01012341234",
    birthDate: "2010-05-05",
    contractParentId: PARENT,
    parentShareConsent: true,
  });
});

test("해제하면 되돌리지 못한 사유와 반 배정 필요를 보여 준다", async () => {
  on("POST", `${URL}/release`, {
    restoreError: "WC100",
    restoreReason: "옛 기관에 올해 졸업 기록이 남아 있습니다.",
    classNeeded: true,
  });
  open();
  await click("해제");
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "해제" }));

  const result = await screen.findByRole("status", { name: "해제 결과" });
  expect(result).toHaveTextContent("옛 기관에 올해 졸업 기록이 남아 있습니다.");
  expect(result).toHaveTextContent("반 배정 필요");
  expect(callsTo("POST", `${URL}/release`)[0]?.options.json).toEqual({
    version: 3,
  });
});

test("해제된 지정은 목록과 같은 소속 정리 필요를 상세에도 보인다", async () => {
  open({
    ...released,
    needsCleanup: true,
    restoreReason: "기관이 닫혔습니다.",
  });
  expect(await screen.findByText("소속 정리 필요")).toBeInTheDocument();
  expect(screen.getByText("기관이 닫혔습니다.")).toBeInTheDocument();
});

test("보기 권한이면 수정과 해제를 감춘다", async () => {
  open(detail, false);
  await screen.findByText("010-****-1234");
  expect(screen.queryByRole("button", { name: "수정" })).toBeNull();
  expect(screen.queryByRole("button", { name: "해제" })).toBeNull();
});
