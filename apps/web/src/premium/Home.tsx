import { Link, Navigate } from "react-router";
import { useAuth } from "@/context/AuthProvider";
import { useMatchedTenantIds } from "@/lib/products";
import { useProgramCategories } from "@/lib/site/hooks";
import { usePremiumAccess } from "@/premium/api";
import board from "@/premium/art/board.svg";
import coaching from "@/premium/art/coaching.svg";
import diagnosis from "@/premium/art/diagnosis.svg";
import goal from "@/premium/art/goal.svg";
import growth from "@/premium/art/growth.svg";
import inquiry from "@/premium/art/inquiry.svg";
import meeting from "@/premium/art/meeting.svg";
import my from "@/premium/art/my.svg";
import option from "@/premium/art/option.svg";
import performance from "@/premium/art/performance.svg";
import regularReport from "@/premium/art/regular-report.svg";
import selfeval from "@/premium/art/selfeval.svg";

interface Card {
  title: string;
  lines: [string, string];
  art: string;
  /** 없으면 눌리지 않는 칸이다. */
  to?: string;
  /** 눌리지 않는 칸에 보이는 안내. */
  closed?: string;
  /** 컨설턴트도 누를 수 있는 칸. */
  consultantOpen?: true;
  suffix?: string;
}

interface HelperCardProps {
  card: {
    name: string;
    description: string | null;
    link: string | null;
    icon_image_url: string | null;
  };
}

interface CardBodyProps {
  card: Card;
  closed: string | undefined;
}

const ROWS: { title: string; cards: Card[] }[] = [
  {
    title: "학생 서비스 메뉴",
    cards: [
      {
        title: "학습진단",
        lines: ["공부 습관과 강약점을", "먼저 확인해요"],
        art: diagnosis,
        to: "/app/learning-diagnosis/survey",
      },
      {
        title: "목표관리",
        lines: ["진로와 목표 대학을", "주간 실행으로 이어가요"],
        art: goal,
        to: "/app/goal",
      },
      {
        title: "성장설계",
        lines: ["학년별 활동과", "성장 로드맵을 설계해요"],
        art: growth,
        to: "/app/growth",
      },
    ],
  },
  {
    title: "멘토와 함께",
    cards: [
      {
        title: "수행평가",
        lines: ["주제 선정부터 첨삭까지", "함께 완성해요"],
        art: performance,
        to: "/app/performance",
      },
      {
        title: "심화탐구",
        lines: ["탐구 주제를 설계하고", "보고서로 완성해요"],
        art: inquiry,
        to: "/app/inquiry",
      },
      {
        title: "자기평가",
        lines: ["활동을 돌아보고", "나의 성장을 기록해요"],
        art: selfeval,
        to: "/app/selfeval",
      },
    ],
  },
  {
    title: "코칭과 현황",
    cards: [
      {
        title: "실시간학습코칭",
        lines: ["Meet로 컨설턴트 멘토와", "월 1회 실시간 코칭"],
        art: meeting,
        closed: "1월 중순에 열려요",
      },
      {
        title: "학습코칭 종합현황표",
        lines: ["선생님의 학생학습", "종합코칭 현황"],
        art: coaching,
        to: "/premium/overview",
      },
      {
        title: "MY서비스",
        lines: ["6대 서비스", "설계, 평가, 결과리포트"],
        art: my,
        to: "/premium/my",
      },
    ],
  },
  {
    title: "리포트와 게시판",
    cards: [
      {
        title: "정기 리포트",
        lines: ["내신결과 상담 리포트", "연간 성장결과 리포트"],
        art: regularReport,
        to: "/premium/reports",
      },
      {
        title: "옵션 서비스",
        suffix: "(해당학생)",
        lines: ["수시카드, 수시면접", "자기소개서, 미술활동보고서"],
        art: option,
        to: "/premium/materials",
      },
      {
        title: "게시판",
        lines: ["위닝에듀 교육칼럼", "입시 정보, 학습법"],
        art: board,
        to: "/info/column",
        consultantOpen: true,
      },
    ],
  },
];

// 컨설턴트에게 닫힌 칸의 안내. 칸에 자기 안내가 있으면 그것이 먼저다.
const CONSULTANT_CLOSED = "컨설턴트 관리에서 이용해요";

const CARD_CLASS =
  "flex h-full min-h-32 items-center justify-between gap-3 rounded-[1.25rem] bg-white py-4 pr-4 pl-7 shadow-sm";

const GRID_CLASS = "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3";
const TITLE_CLASS = "break-keep text-lg font-bold text-[#0f1e4a]";

const TEXT_CLASS = "break-keep text-[0.8125rem] leading-relaxed text-[#4b5565]";
const ART_CLASS = "h-24 w-28 shrink-0";

const LINK_CARD_CLASS = `${CARD_CLASS} transition hover:-translate-y-0.5 hover:shadow-md`;

const NOTE_CLASS = "text-xs font-semibold text-[#2847e0]";

function CardBody({ card, closed }: CardBodyProps) {
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className={TITLE_CLASS}>
          {card.title}
          {card.suffix && (
            <span className="text-sm font-medium text-[#5b6478]">
              {card.suffix}
            </span>
          )}
        </h3>
        <p className={TEXT_CLASS}>
          {card.lines[0]}
          <br />
          {card.lines[1]}
        </p>
        {closed && <p className={NOTE_CLASS}>{closed}</p>}
      </div>
      <img src={card.art} alt="" className={ART_CLASS} />
    </>
  );
}

function HelperCard({ card }: HelperCardProps) {
  const link = card.link?.trim() ?? "";
  const external = /^https?:\/\//i.test(link);
  // "//" 와 "/\" 는 브라우저가 다른 사이트 주소로 읽는다. "/services" 는 목적지가 없는 기본값이다.
  const internal = /^\/(?![/\\])/.test(link) && link !== "/services";
  const body = (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className={TITLE_CLASS}>{card.name}</h3>
        {card.description && (
          <p className={`whitespace-pre-line ${TEXT_CLASS}`}>
            {card.description}
          </p>
        )}
        {!external && !internal && <p className={NOTE_CLASS}>준비 중이에요</p>}
      </div>
      {card.icon_image_url && (
        <img
          src={card.icon_image_url}
          alt=""
          className={`object-contain ${ART_CLASS}`}
        />
      )}
    </>
  );

  if (external) {
    return (
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK_CARD_CLASS}
      >
        {body}
        <span className="sr-only">(새 창)</span>
      </a>
    );
  }
  if (internal) {
    return (
      <Link to={link} className={LINK_CARD_CLASS}>
        {body}
      </Link>
    );
  }
  return <div className={CARD_CLASS}>{body}</div>;
}

// 관리자가 "핵심 서비스"에 등록한 카드의 줄. 외부 서비스로 가는 메뉴를 관리자가 정한다.
// 본사이트와 달리 내 기관을 직접 고른 카드만 보인다. 공통 카드와 본사만 고른 카드는 뺀다.
function HelperRow() {
  const { ids } = useMatchedTenantIds();
  const items = useProgramCategories().data?.items ?? [];
  // tenant_ids 가 있으면 그것만 본다. 없으면 옛 tenant_id 로 판정한다(본사이트와 같다).
  const cards = items.filter(({ tenant_id, tenant_ids }) =>
    (tenant_ids ?? (tenant_id ? [tenant_id] : [])).some((id) =>
      ids.includes(id),
    ),
  );
  if (cards.length === 0) return null;

  return (
    <section className="mt-5">
      <h2 className="mb-2.5 text-sm font-semibold text-[#2b3150]">
        진로와 학습 도우미
      </h2>
      <ul className={GRID_CLASS}>
        {cards.map((card) => (
          <li key={card.id}>
            <HelperCard card={card} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Home() {
  const { session, isReady } = useAuth();
  // 문(AccessGate)이 읽어 둔 판정이다. console 로 이 화면에 오는 사람은 컨설턴트뿐이다.
  const { data: access } = usePremiumAccess(session?.user.id);
  const isConsultant = access?.status === "console";

  if (!isReady) return <main className="min-h-screen bg-[#f6f8fb] pt-16" />;
  // 비로그인 첫 화면은 로그인 랜딩이다(COM-016).
  if (!session?.user) return <Navigate to="/login" replace />;

  return (
    <main className="min-h-screen bg-[#f6f8fb] pt-16">
      <div className="mx-auto max-w-288 px-5 py-10">
        <h1 className="mb-10 flex flex-col gap-2 text-center break-keep text-xl text-[#0f1e4a] md:text-2xl">
          혼자 준비하지 않는 진로진학
          <strong className="text-2xl md:text-4xl">
            나만의 컨설턴트가 끝까지 함께해요
          </strong>
        </h1>
        {ROWS.map((row) => (
          <section key={row.title} className="mt-5">
            <h2 className="mb-2.5 text-sm font-semibold text-[#2b3150]">
              {row.title}
            </h2>
            <ul className={GRID_CLASS}>
              {row.cards.map((card) => {
                const blocked = isConsultant && !card.consultantOpen;
                const closed = blocked
                  ? (card.closed ?? CONSULTANT_CLOSED)
                  : card.closed;
                return (
                  <li key={card.title}>
                    {card.to && !blocked ? (
                      <Link to={card.to} className={LINK_CARD_CLASS}>
                        <CardBody card={card} closed={closed} />
                      </Link>
                    ) : (
                      <div className={CARD_CLASS}>
                        <CardBody card={card} closed={closed} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <HelperRow />
      </div>
    </main>
  );
}
