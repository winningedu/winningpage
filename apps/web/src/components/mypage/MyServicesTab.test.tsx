import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import MyServicesTab from "@/components/mypage/MyServicesTab";
import { site } from "@/config/site";

// 무료 진단(회원가입 1회, grant 미적재) 전용 합성 카드 — 파일 상단 주석
// "무료 진단 전용 합성 카드(2026-09-02)" 참고. diagnosis_reports 행 유무 ×
// grant 유무 조합으로 카드 노출/중복 방지를 검증한다.

const state = vi.hoisted(() => ({
  grants: [] as Record<string, unknown>[],
  ledger: [] as Record<string, unknown>[],
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => ({ userId: "user-1" }),
}));

vi.mock("@/lib/diagnosisAccess", () => ({
  checkDiagnosisAccess: vi.fn(async () => ({
    allowed: true,
    freeAvailable: null,
    quotaRemaining: null,
    quotaTotal: null,
    planEndsAt: null,
  })),
}));

const mockListDiagnosisReports = vi.fn();
vi.mock("@/lib/diagnosisReportQueries", () => ({
  listDiagnosisReports: (...args: unknown[]) =>
    mockListDiagnosisReports(...args),
}));

// 나의 서비스 서버 경로(GET /api/mypage/service-grants)가 두 원장을 함께 돌려준다.
// api.get(...).json(schema) 흉내. 스키마로 한 번 읽어 계약과 맞는지도 본다.
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: {
    get: () => ({
      json: async (schema: { parse: (value: unknown) => unknown }) =>
        schema.parse({ grants: state.grants, ledger: state.ledger }),
    }),
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
    },
  },
}));

const queryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderTab() {
  return render(
    <QueryClientProvider client={queryClient()}>
      <MemoryRouter>
        <MyServicesTab />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const DIAGNOSE_GRANT = {
  id: "grant-1",
  program_key: "diagnose",
  granted_sessions: 1,
  granted_months: null,
  starts_at: "2026-01-01T00:00:00Z",
  expires_at: "2026-02-01T00:00:00Z",
  first_accessed_at: "2026-01-02T00:00:00Z",
};

describe("MyServicesTab — 무료 진단 합성 카드", () => {
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("diagnosis_reports 행이 있고 grant가 없으면 무료 1회 카드를 합성한다", async () => {
    mockListDiagnosisReports.mockResolvedValue([
      {
        attempt_id: "attempt-free-1",
        diagnosed_at: "2026-09-01T00:00:00Z",
      },
    ]);

    renderTab();

    await waitFor(() =>
      expect(screen.getByText("위닝 학습진단")).toBeInTheDocument(),
    );
    expect(screen.getByText("무료 1회")).toBeInTheDocument();
    const reportLink = screen.getByRole("link", {
      name: "결과 리포트 보기",
    });
    expect(reportLink).toHaveAttribute(
      "href",
      "/learning-diagnosis/report/attempt-free-1",
    );
  });

  it("diagnosis_reports 행이 없으면 카드를 렌더하지 않는다(빈 상태)", async () => {
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByText("아직 결제한 서비스가 없어요"),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText("위닝 학습진단")).not.toBeInTheDocument();
  });

  it("grant 기반 diagnose 카드가 이미 있으면 중복 합성하지 않는다", async () => {
    state.grants = [DIAGNOSE_GRANT];
    mockListDiagnosisReports.mockResolvedValue([
      {
        attempt_id: "attempt-paid-1",
        diagnosed_at: "2026-09-01T00:00:00Z",
      },
    ]);

    renderTab();

    await waitFor(() =>
      expect(screen.getByText("위닝 학습진단")).toBeInTheDocument(),
    );
    expect(screen.getAllByText("위닝 학습진단")).toHaveLength(1);
    expect(screen.queryByText("무료 1회")).not.toBeInTheDocument();
  });
});

describe("MyServicesTab 서버 경로", () => {
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("회차 소비 원장을 grant 별로 합산해 잔여 회차를 보여 준다", async () => {
    state.grants = [
      {
        id: "grant-suhaeng",
        program_key: "suhaeng",
        granted_sessions: 6,
        granted_months: null,
        starts_at: "2026-01-01T00:00:00Z",
        expires_at: "2099-01-01T00:00:00Z",
        first_accessed_at: null,
      },
    ];
    state.ledger = [
      { grant_id: "grant-suhaeng", delta: -1 },
      { grant_id: "grant-suhaeng", delta: -2 },
    ];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    expect(await screen.findByText("잔여 3회")).toBeInTheDocument();
  });
});

describe("MyServicesTab 성장설계 항목", () => {
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("growth grant 는 서비스명을 그대로 보여 주고 /app/growth 로 연결한다", async () => {
    state.grants = [
      {
        id: "grant-growth",
        program_key: "growth",
        granted_sessions: null,
        granted_months: 6,
        starts_at: "2026-01-01T00:00:00Z",
        expires_at: "2099-01-01T00:00:00Z",
        first_accessed_at: "2026-01-02T00:00:00Z",
      },
    ];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    await waitFor(() =>
      expect(screen.getByText("위닝 성장설계")).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: /프로그램 가기/ })).toHaveAttribute(
      "href",
      "/app/growth",
    );
  });

  it("selfeval grant 는 위닝 자기평가서 이름으로 /app/selfeval 에 연결한다", async () => {
    state.grants = [
      {
        id: "grant-selfeval",
        program_key: "selfeval",
        granted_sessions: 3,
        granted_months: null,
        starts_at: "2026-01-01T00:00:00Z",
        expires_at: "2099-01-01T00:00:00Z",
        first_accessed_at: "2026-01-02T00:00:00Z",
      },
    ];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    await waitFor(() =>
      expect(screen.getByText("위닝 자기평가서")).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: /프로그램 가기/ })).toHaveAttribute(
      "href",
      "/app/selfeval",
    );
  });
});

describe("MyServicesTab 심화탐구 항목", () => {
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("inquiry grant 는 위닝 심화탐구로 보여 주고 /app/inquiry 로 연결한다", async () => {
    state.grants = [
      {
        id: "grant-inquiry",
        program_key: "inquiry",
        granted_sessions: null,
        granted_months: 6,
        starts_at: "2026-01-01T00:00:00Z",
        expires_at: "2099-01-01T00:00:00Z",
        first_accessed_at: "2026-01-02T00:00:00Z",
      },
    ];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    await waitFor(() =>
      expect(screen.getByText("위닝 심화탐구")).toBeInTheDocument(),
    );
    expect(screen.getByRole("link", { name: /프로그램 가기/ })).toHaveAttribute(
      "href",
      "/app/inquiry",
    );
  });
});

describe("MyServicesTab - 스쿨멘토 서비스 이름", () => {
  afterEach(() => {
    state.grants = [];
    mockListDiagnosisReports.mockReset();
    vi.doUnmock("@/config/site");
    vi.resetModules();
  });

  it("학습진단 카드 이름에 '위닝 '을 붙이지 않는다", async () => {
    vi.resetModules();
    vi.doMock("@/config/site", () => ({
      site: { brandName: "스쿨멘토", features: { stripWinningPrefix: true } },
    }));
    state.grants = [DIAGNOSE_GRANT];
    mockListDiagnosisReports.mockResolvedValue([]);
    const { default: Tab } = await import("@/components/mypage/MyServicesTab");

    render(
      <QueryClientProvider client={queryClient()}>
        <MemoryRouter>
          <Tab />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByText("학습진단")).toBeInTheDocument(),
    );
    expect(screen.queryByText("위닝 학습진단")).not.toBeInTheDocument();
  });
});

describe("MyServicesTab - 이용 중인 학습진단 카드", () => {
  const MULTI_SESSION_GRANT = {
    id: "grant-multi",
    program_key: "diagnose",
    granted_sessions: 15,
    granted_months: null,
    starts_at: "2026-01-01T00:00:00Z",
    expires_at: "2099-01-01T00:00:00Z",
    first_accessed_at: "2026-01-02T00:00:00Z",
  };

  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("리포트가 있으면 결과 리포트 보기와 검사하기를 함께 보여 준다", async () => {
    state.grants = [MULTI_SESSION_GRANT];
    state.ledger = [
      { grant_id: "grant-multi", delta: -1 },
      { grant_id: "grant-multi", delta: -1 },
    ];
    mockListDiagnosisReports.mockResolvedValue([
      {
        attempt_id: "attempt-multi-3",
        diagnosed_at: "2026-09-01T00:00:00Z",
      },
    ]);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "결과 리포트 보기" }),
      ).toHaveAttribute("href", "/learning-diagnosis/report/attempt-multi-3"),
    );
    expect(screen.getByRole("link", { name: /검사하기/ })).toHaveAttribute(
      "href",
      "/app/learning-diagnosis/survey/1",
    );
  });

  it("리포트가 없으면 검사하기만 보여 준다", async () => {
    state.grants = [MULTI_SESSION_GRANT];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /검사하기/ }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText("결과 리포트 보기")).not.toBeInTheDocument();
  });
});

describe("MyServicesTab - 학습진단 리포트가 여러 건일 때 (QA 2026-11-26 6-1)", () => {
  const TWO_REPORTS = [
    { attempt_id: "attempt-2", diagnosed_at: "2026-10-01T00:00:00Z" },
    { attempt_id: "attempt-1", diagnosed_at: "2026-09-01T00:00:00Z" },
  ];

  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("완료 카드: 2건 이상이면 리포트 목록으로 연결한다", async () => {
    state.grants = [DIAGNOSE_GRANT];
    state.ledger = [{ grant_id: "grant-1", delta: -1 }];
    mockListDiagnosisReports.mockResolvedValue(TWO_REPORTS);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "결과 리포트 보기" }),
      ).toHaveAttribute("href", "/mypage/report/diagnosis"),
    );
  });

  it("이용 중 카드: 2건 이상이면 리포트 목록으로 연결한다", async () => {
    state.grants = [
      {
        ...DIAGNOSE_GRANT,
        granted_sessions: 5,
        expires_at: "2099-01-01T00:00:00Z",
      },
    ];
    mockListDiagnosisReports.mockResolvedValue(TWO_REPORTS);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "결과 리포트 보기" }),
      ).toHaveAttribute("href", "/mypage/report/diagnosis"),
    );
  });

  it("무료 카드: 2건 이상이면 리포트 목록으로 연결한다", async () => {
    mockListDiagnosisReports.mockResolvedValue(TWO_REPORTS);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "결과 리포트 보기" }),
      ).toHaveAttribute("href", "/mypage/report/diagnosis"),
    );
  });

  it("완료 카드: 1건이면 그 리포트로 바로 연결한다", async () => {
    state.grants = [DIAGNOSE_GRANT];
    state.ledger = [{ grant_id: "grant-1", delta: -1 }];
    mockListDiagnosisReports.mockResolvedValue([TWO_REPORTS[0]]);

    renderTab();

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "결과 리포트 보기" }),
      ).toHaveAttribute("href", "/learning-diagnosis/report/attempt-2"),
    );
  });
});

describe("MyServicesTab 만료일 표시", () => {
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  // expires_at 은 배타 상한이다. 화면에는 마지막 이용일을 보인다.
  const startsAt = new Date(2026, 0, 1).toISOString();

  function periodGrant(expiresAt: Date) {
    return {
      id: "grant-period",
      program_key: "target",
      granted_sessions: null,
      granted_months: 1,
      starts_at: startsAt,
      expires_at: expiresAt.toISOString(),
      first_accessed_at: null,
    };
  }

  it("기간권 카드는 자정이 아닌 만료 값의 그날을 끝 날짜로 보인다", async () => {
    state.grants = [periodGrant(new Date(2099, 0, 1, 10, 0, 0))];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    expect(
      await screen.findByText("2026.01.01 ~ 2099.01.01"),
    ).toBeInTheDocument();
  });

  it("기간권 카드는 현지 자정 만료 값의 전날을 끝 날짜로 보인다", async () => {
    state.grants = [periodGrant(new Date(2099, 0, 1))];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();

    expect(
      await screen.findByText("2026.01.01 ~ 2098.12.31"),
    ).toBeInTheDocument();
  });

  it("기간권 유효기간 상세 행도 같은 끝 날짜를 쓴다", async () => {
    state.grants = [periodGrant(new Date(2099, 0, 1))];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();
    fireEvent.click(
      await screen.findByRole("button", {
        name: /2026\.01\.01 ~ 2098\.12\.31/,
      }),
    );

    expect(await screen.findAllByText("2026.01.01 ~ 2098.12.31")).toHaveLength(
      2,
    );
  });

  it("기간권 유효기간 상세 행 값은 잘리지 않고 줄바꿈된다", async () => {
    state.grants = [periodGrant(new Date(2099, 0, 1))];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();
    fireEvent.click(
      await screen.findByRole("button", {
        name: /2026\.01\.01 ~ 2098\.12\.31/,
      }),
    );

    const value = within(await screen.findByRole("dialog")).getByText(
      "2026.01.01 ~ 2098.12.31",
    );
    expect(value).not.toHaveClass("truncate");
    expect(value).toHaveClass("break-keep", "wrap-anywhere", "min-w-0");
  });

  it("회차권 유효기간 상세는 마지막 이용일까지로 보인다", async () => {
    state.grants = [
      {
        id: "grant-session",
        program_key: "inquiry",
        granted_sessions: 3,
        granted_months: null,
        starts_at: startsAt,
        expires_at: new Date(2099, 0, 1).toISOString(),
        first_accessed_at: null,
      },
    ];
    mockListDiagnosisReports.mockResolvedValue([]);

    renderTab();
    fireEvent.click(
      await screen.findByRole("button", { name: /유효기간 최대/ }),
    );

    expect(await screen.findByText(/\(2098\.12\.31까지\)/)).toBeInTheDocument();
    expect(
      screen.getByText("먼저 만료되는 회차부터 자동으로 사용돼요."),
    ).toBeInTheDocument();
  });
});

describe("MyServicesTab 프리미엄 사이트(COM-019)", () => {
  beforeAll(() => {
    site.features.checkout = false;
  });
  afterAll(() => {
    site.features.checkout = true;
  });
  afterEach(() => {
    state.grants = [];
    state.ledger = [];
    mockListDiagnosisReports.mockReset();
  });

  it("빈 상태는 결제를 말하지 않고 가격표 링크가 없다", async () => {
    mockListDiagnosisReports.mockResolvedValue([]);
    const { container } = renderTab();

    await screen.findByText("아직 이용 중인 서비스가 없어요");
    expect(container.querySelector('a[href^="/pricing"]')).toBeNull();
  });

  it("끝난 이용권 카드에도 가격표 링크가 없다", async () => {
    state.grants = [DIAGNOSE_GRANT];
    mockListDiagnosisReports.mockResolvedValue([]);
    const { container } = renderTab();

    await screen.findByText("위닝 학습진단");
    expect(container.querySelector('a[href^="/pricing"]')).toBeNull();
    expect(
      screen.getByText("리포트를 준비하고 있어요. 잠시 후 다시 확인해 주세요."),
    ).toBeInTheDocument();
  });
});

describe("MyServicesTab 콜멘토 단추", () => {
  const before = { ...site.features };
  afterEach(() => {
    Object.assign(site.features, before);
    state.grants = [];
    mockListDiagnosisReports.mockReset();
  });

  // 프리미엄만 지운다. 스쿨멘토는 콜멘토가 꺼져 있어도 지금 그대로다.
  it.each([
    ["프리미엄", true, false, 0],
    ["스쿨멘토", false, false, 1],
    ["본 사이트", false, true, 1],
  ])(
    "%s 의 이용 중 콜멘토 상담 기록 단추 수",
    async (_name, premiumSite, callmentor, count) => {
      Object.assign(site.features, { premiumSite, callmentor });
      mockListDiagnosisReports.mockResolvedValue([]);
      state.grants = [
        {
          ...DIAGNOSE_GRANT,
          id: "grant-mentor",
          program_key: "mentor",
          expires_at: "2099-01-01T00:00:00Z",
        },
      ];

      renderTab();

      expect(await screen.findByText("위닝 콜멘토")).toBeInTheDocument();
      expect(
        screen.queryAllByRole("link", { name: /상담 기록 보기/ }),
      ).toHaveLength(count);
    },
  );
});
