import AdmissionSection, {
  type AdmissionData,
} from "@/components/renewal/report/AdmissionSection";
import DimensionBarChart from "@/components/renewal/report/DimensionBarChart";
import InsightColumns from "@/components/renewal/report/InsightColumns";
import ReadinessOverview from "@/components/renewal/report/ReadinessOverview";
import RecommendServices from "@/components/renewal/report/RecommendServices";
import ReportSheetA4 from "@/components/renewal/report/ReportSheetA4";

interface ReportPageTwoProps {
  data: {
    readiness: {
      scoreLabel: string;
      summaryLines: string[];
      areas: Array<{
        name: string;
        score: number;
        tone?: string;
        status?: string;
      }>;
    };
    strengths: string[];
    improvements: string[];
    admission: AdmissionData;
    recommendations: Array<{
      rank?: string;
      name?: string;
      desc?: string;
      chips: string[];
    }>;
    notices?: {
      traitIntro?: string | null;
      hexCaption?: string | null;
      goalCompare?: string | null;
      reportBasis?: string | null;
      reportLimit?: string | null;
      probNote?: string | null;
      admissionNote?: string | null;
      serviceLimit?: string | null;
      skipNote?: string | null;
      sincerityBanner?: string | null;
      sincerityAct?: string | null;
    };
  };
  // ReportSheetA4 totalPages 계약(2026-08-21) — 부록 렌더 여부(hasReportExtras)로
  // FreeDiagnosisReport 가 한 번만 계산해 전 시트·부록 페이지에 동일한 값을 내려보낸다.
  totalPages: number;
}

// 결과 리포트 2페이지(A4-4) — [학교 생활 및 입시 준비도 + 6영역 바 그래프 | 목표 대학
// 입결 비교] 2단 스플릿 / 잘하고 있는 부분·보완할 부분 / 추천 지원 서비스.
// 전 섹션 static 카피 없음 — data prop 하나에서 하향 주입(props 계약 준수).
const ReportPageTwo = ({ data, totalPages }: ReportPageTwoProps) => {
  const {
    readiness,
    strengths,
    improvements,
    admission,
    recommendations,
    notices,
  } = data;

  return (
    <ReportSheetA4 page={2} totalPages={totalPages}>
      {/* fd-readiness-admission-split — 2026-08-21 사용자 지시: 준비도(좌)·입결 비교(우)를
          같은 선상의 2단으로. 새 lg: 값(grid-cols-[30.875rem_30.875rem] gap-x-4)을
          report-print.css 가 그대로 복사하는 기존 관례(화면=인쇄 프리뷰)를 따른다.
          InsightColumns(잘하고/보완할)는 종전대로 이 2단 아래 전폭으로 남는다. */}
      <div className="fd-readiness-admission-split grid grid-cols-1 lg:grid-cols-[30.875rem_30.875rem] lg:gap-x-4">
        <div>
          <ReadinessOverview
            scoreLabel={readiness.scoreLabel}
            summaryLines={readiness.summaryLines}
          />
          <DimensionBarChart areas={readiness.areas} />
        </div>
        <AdmissionSection admission={admission} />
      </div>
      <InsightColumns strengths={strengths} improvements={improvements} />
      {/* exactOptionalPropertyTypes 대응 — undefined일 때 leadNote 키 생략(RecommendServices 미수정 범위). */}
      <RecommendServices
        cards={recommendations}
        {...(notices?.serviceLimit !== undefined
          ? { leadNote: notices.serviceLimit }
          : {})}
      />

      {/*
        notices.reportBasis(산출 근거 고지)는 원래 여기(2페이지 하단) 각주였으나, 부록이
        인쇄에 포함되면서(행 102) 2페이지가 더 이상 문서의 끝이 아니게 됐다 — 사용자 지시
        (2026-08-21)로 문서 전체의 맨 끝(ReportScreenExtras 하단)으로 이동했다.
        새 고지가 생기면 여기 쌓지 말고 의미상 소속 섹션을 먼저 찾아라.
      */}
    </ReportSheetA4>
  );
};

export default ReportPageTwo;
