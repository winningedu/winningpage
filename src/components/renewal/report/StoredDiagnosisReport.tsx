import { diagnosisV3DocumentSchema } from "@winning/core/diagnosis-v3/document.js";
import { SCHEMA_VERSION } from "@winning/core/diagnosis-v3/version.js";
import DiagnosisReportView, {
  type DiagnosisReportData,
} from "@/components/renewal/report/DiagnosisReportView";
import LaterPages from "@/components/renewal/report/v3/LaterPages";
import ReportV3View from "@/components/renewal/report/v3/ReportV3View";
import { withStoredGradeRaw } from "@/lib/diagnosisReport";
import type { DiagnosisReportRow } from "@/lib/diagnosisReportQueries";

interface StoredDiagnosisReportProps {
  row: Pick<
    DiagnosisReportRow,
    "schema_version" | "payload" | "snapshot" | "diagnosed_at"
  >;
  /** PDF file name student; legacy view falls back to payload student name */
  studentName?: string | null;
  /** view only (teacher console): the report without its PDF button or PDF notice */
  readOnly?: boolean;
}

/**
 * A stored diagnosis_reports row, drawn by the view of its schema version:
 * v3 rows (SCHEMA_VERSION) use ReportV3View, every older row keeps the legacy
 * DiagnosisReportView exactly as before. Shared by the self and parent routes.
 */
export default function StoredDiagnosisReport({
  row,
  studentName,
  readOnly = false,
}: StoredDiagnosisReportProps) {
  if (row.schema_version === SCHEMA_VERSION) {
    const parsed = diagnosisV3DocumentSchema.safeParse(row.payload);
    if (!parsed.success) {
      // Values can hold personal data, so only the issue paths are logged.
      console.warn(
        "[diagnosis-report] stored v3 payload invalid:",
        parsed.error.issues.map((issue) => issue.path.join(".")),
      );
      return (
        <main className="flex min-h-screen items-center justify-center bg-white pt-16">
          <p className="text-[0.9375rem] font-medium text-ink">
            리포트를 찾을 수 없습니다.
          </p>
        </main>
      );
    }
    const { pages } = parsed.data;
    return (
      <ReportV3View
        pages={pages}
        laterPages={<LaterPages pages={pages} />}
        diagnosedAt={row.diagnosed_at}
        studentName={studentName ?? null}
        readOnly={readOnly}
      />
    );
  }

  return (
    <DiagnosisReportView
      data={
        withStoredGradeRaw(row.payload, row.snapshot) as DiagnosisReportData
      }
      studentName={studentName ?? null}
      readOnly={readOnly}
    />
  );
}
