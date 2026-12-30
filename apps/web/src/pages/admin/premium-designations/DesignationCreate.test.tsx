// 새 지정. 필수 칸, 학년 고르기, 보내는 값.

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
  PATH,
  renderDesignations,
} from "@/pages/admin/premium-designations/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const STUDENT = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const TENANT = "1f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const CLASS = "2f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
const PARENT = "3f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";

const student = (grade: string | null) => ({
  id: STUDENT,
  name: "김지원",
  phone: "010-****-1234",
  email: "a@example.com",
  grade,
});

const oneClass = [
  {
    tenantId: TENANT,
    tenantName: "위닝학원",
    classId: CLASS,
    className: "A반",
    groupName: null,
    grade: null,
  },
];

function setup(grade: string | null, classes: object[] = oneClass) {
  on("GET", `${BASE}/students?q=%EA%B9%80`, {
    items: [student(grade)],
    total: 1,
  });
  on("GET", `${BASE}/students/${STUDENT}/parents`, {
    items: [{ id: PARENT, name: "김부모", phone: null }],
    total: 1,
  });
  on("GET", `${BASE}/classes`, { items: classes, total: classes.length });
  on("POST", BASE, { id: "d9" });
  return renderDesignations(`${PATH}/new`);
}

const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => screen.getByRole("button", { name: "지정" });

async function pickStudent() {
  fill(/학생 검색/, "김");
  fireEvent.click(await screen.findByRole("button", { name: /김지원/ }));
  await screen.findByRole("option", { name: /A반/ });
}

function fillRequired() {
  fill("반", CLASS);
  fill("시작일", "2027-01-01");
  fill("종료일", "2027-12-31");
  fill("시간대", "Asia/Seoul");
  fill("휴대폰", "01012341234");
}

beforeEach(() => resetApi());
afterEach(() => {
  cleanup();
  toast.close();
});

test("검색어는 입력이 300 ms 멈춘 뒤에 보내고 무엇을 찾는지 적는다", async () => {
  setup("고1");
  fill("학생 검색(이름, 휴대폰 뒤 4자리)", "김");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(callsTo("GET", `${BASE}/students?q=%EA%B9%80`)).toHaveLength(0);

  await screen.findByRole("button", { name: /김지원/ });
  expect(callsTo("GET", `${BASE}/students?q=%EA%B9%80`)).toHaveLength(1);
});

test("첫 검색에만 스켈레톤을 보이고 다음 결과가 올 때까지 앞 결과를 흐리게 둔다", async () => {
  setup("고1");
  on("GET", `${BASE}/students?q=%EB%B0%95`, () => new Promise(() => {}));
  fill(/학생 검색/, "김");
  expect(
    await screen.findByRole("status", { name: "회원을 검색하는 중입니다." }),
  ).toBeInTheDocument();
  const found = await screen.findByRole("button", { name: /김지원/ });
  fill(/학생 검색/, "박");

  await waitFor(() => expect(found.closest(".opacity-60")).not.toBeNull());
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("학년이 비어 있으면 고르기 전에는 저장되지 않는다", async () => {
  setup(null);
  await pickStudent();
  expect(screen.getByLabelText("시간대")).toHaveValue("");
  fillRequired();

  expect(screen.getByLabelText("학년")).toHaveValue("");
  expect(save()).toBeDisabled();
  fill("학년", "졸업");
  expect(save()).toBeEnabled();
});

test("지금 학년을 미리 채우고, 고른 반의 기관과 함께 보낸 뒤 상세로 간다", async () => {
  const { router } = setup("고1");
  await pickStudent();
  expect(screen.getByLabelText("학년")).toHaveValue("고1");
  fillRequired();
  fireEvent.click(save());

  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`${PATH}/d9`),
  );
  expect(callsTo("POST", BASE)[0]?.options.json).toEqual({
    studentId: STUDENT,
    tenantId: TENANT,
    classId: CLASS,
    grade: "고1",
    startDate: "2027-01-01",
    endDate: "2027-12-31",
    timeZone: "Asia/Seoul",
    phone: "01012341234",
    birthDate: null,
    contractParentId: null,
    under14Consent: false,
    parentShareConsent: false,
  });
});

test.each([
  ["시작일", ""],
  ["종료일", ""],
  ["종료일", "2026-12-31"],
  ["시간대", ""],
  ["휴대폰", "  "],
  ["반", ""],
])("%s 값이 '%s' 이면 저장할 수 없다", async (label, value) => {
  setup("고1");
  await pickStudent();
  fillRequired();
  expect(save()).toBeEnabled();
  fill(label, value);
  expect(save()).toBeDisabled();
});

test("생년월일, 계약 학부모, 두 동의는 골라서 보낸다", async () => {
  setup("고1");
  await pickStudent();
  fillRequired();
  fill(/생년월일/, "2014-05-05");
  await screen.findByRole("option", { name: "김부모" });
  fill(/계약 학부모/, PARENT);
  fireEvent.click(screen.getByLabelText("14세 미만 서면 동의 확인"));
  fireEvent.click(screen.getByLabelText("학부모 정보 공유 동의(선택)"));
  fireEvent.click(save());

  await waitFor(() => expect(callsTo("POST", BASE)).toHaveLength(1));
  expect(callsTo("POST", BASE)[0]?.options.json).toMatchObject({
    birthDate: "2014-05-05",
    contractParentId: PARENT,
    under14Consent: true,
    parentShareConsent: true,
  });
});

test.each([
  ["끈 채로 보낸다", false],
  ["다시 켜면 켠 값을 보낸다", true],
])(
  "계약 학부모를 바꾸면 앞 학부모의 공유 동의를 끄고 %s",
  async (_name, retick) => {
    const other = "4f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
    setup("고1");
    on("GET", `${BASE}/students/${STUDENT}/parents`, {
      items: [
        { id: PARENT, name: "김부모", phone: null },
        { id: other, name: "이부모", phone: null },
      ],
      total: 2,
    });
    await pickStudent();
    fillRequired();
    await screen.findByRole("option", { name: "이부모" });
    const consent = () => screen.getByLabelText("학부모 정보 공유 동의(선택)");
    fill(/계약 학부모/, PARENT);
    fireEvent.click(consent());
    fill(/계약 학부모/, other);
    expect(consent()).not.toBeChecked();
    // 같은 학부모를 다시 고르면 바뀐 것이 없다.
    fill(/계약 학부모/, other);
    if (retick) fireEvent.click(consent());
    fireEvent.click(save());

    await waitFor(() => expect(callsTo("POST", BASE)).toHaveLength(1));
    expect(callsTo("POST", BASE)[0]?.options.json).toMatchObject({
      contractParentId: other,
      parentShareConsent: retick,
    });
  },
);

test("학생을 바꾸면 앞 학생의 연락처, 생년월일, 학부모, 동의가 남지 않는다", async () => {
  const other = "8f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
  setup("고1");
  on("GET", `${BASE}/students?q=%EA%B9%80`, {
    items: [student("고1"), { ...student("고2"), id: other, name: "김민수" }],
    total: 2,
  });
  on("GET", `${BASE}/students/${other}/parents`, { items: [], total: 0 });
  await pickStudent();
  fillRequired();
  fill(/생년월일/, "2014-05-05");
  await screen.findByRole("option", { name: "김부모" });
  fill(/계약 학부모/, PARENT);
  fireEvent.click(screen.getByLabelText("14세 미만 서면 동의 확인"));
  fireEvent.click(screen.getByLabelText("학부모 정보 공유 동의(선택)"));

  fireEvent.click(screen.getByRole("button", { name: /김민수/ }));
  expect(screen.getByLabelText("휴대폰")).toHaveValue("");
  fill("휴대폰", "01099998888");
  fireEvent.click(save());

  await waitFor(() => expect(callsTo("POST", BASE)).toHaveLength(1));
  expect(callsTo("POST", BASE)[0]?.options.json).toEqual({
    studentId: other,
    tenantId: TENANT,
    classId: CLASS,
    grade: "고2",
    startDate: "2027-01-01",
    endDate: "2027-12-31",
    timeZone: "Asia/Seoul",
    phone: "01099998888",
    birthDate: null,
    contractParentId: null,
    under14Consent: false,
    parentShareConsent: false,
  });
});

test("고른 학년에 맞는 반만 보이고, 학년을 바꿔 맞지 않으면 반을 비운다", async () => {
  const room = (classId: string, className: string, grade: string | null) => ({
    tenantId: TENANT,
    tenantName: "위닝학원",
    classId,
    className,
    groupName: null,
    grade,
  });
  setup("고1", [
    room(CLASS, "A반", null),
    room(PARENT, "B반", "고1"),
    room(TENANT, "C반", "고2"),
  ]);
  await pickStudent();
  const classNames = () =>
    within(screen.getByLabelText("반"))
      .getAllByRole("option")
      .map((option) => option.textContent);
  expect(classNames()).toEqual([
    "반을 선택하세요",
    "위닝학원 A반",
    "위닝학원 B반",
  ]);

  fill("반", PARENT);
  fill("학년", "고2");
  expect(screen.getByLabelText("반")).toHaveValue("");
  expect(classNames()).toEqual([
    "반을 선택하세요",
    "위닝학원 A반",
    "위닝학원 C반",
  ]);

  fill("반", CLASS);
  fill("학년", "졸업");
  expect(screen.getByLabelText("반")).toHaveValue(CLASS);
  expect(classNames()).toEqual(["반을 선택하세요", "위닝학원 A반"]);
});

test("학부모 목록을 못 읽으면 알린다", async () => {
  setup("고1");
  on("GET", `${BASE}/students/${STUDENT}/parents`, () => {
    throw new FakeApiError(500, "INTERNAL_ERROR");
  });
  await pickStudent();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "학부모를 불러오지 못했습니다.",
  );
});

test("수정 권한이 있을 때만 목록의 새 지정 링크가 있고 새 지정 주소도 막는다", async () => {
  on("GET", `${BASE}?page=1`, { items: [], total: 0 });
  const view = renderDesignations(PATH);
  expect(await screen.findByRole("link", { name: "새 지정" })).toHaveAttribute(
    "href",
    `${PATH}/new`,
  );
  view.unmount();

  const { router } = renderDesignations(`${PATH}/new`, false);
  await waitFor(() => expect(router.state.location.pathname).toBe(PATH));
  expect(screen.queryByRole("link", { name: "새 지정" })).toBeNull();
});
