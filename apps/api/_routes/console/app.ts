// 콘솔 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "#api/_lib/hono/factory.js";
import { admissionCoaching } from "#api/_routes/console/admission-coaching.js";
import { assignPool } from "#api/_routes/console/assign-pool.js";
import { changePassword } from "#api/_routes/console/change-password.js";
import { classesCapacity } from "#api/_routes/console/classes/capacity.js";
import { classesDelete } from "#api/_routes/console/classes/delete.js";
import { classes } from "#api/_routes/console/classes.js";
import { coachingPrintLog } from "#api/_routes/console/coaching/print-log.js";
import { coachingReport } from "#api/_routes/console/coaching/report.js";
import { coachingService } from "#api/_routes/console/coaching/service.js";
import { coachingStudents } from "#api/_routes/console/coaching/students.js";
import { coaching } from "#api/_routes/console/coaching.js";
import { counselStatus } from "#api/_routes/console/counsel-status.js";
import { dashboard } from "#api/_routes/console/dashboard.js";
import { enrollmentExport } from "#api/_routes/console/enrollment/export.js";
import { enrollmentSummary } from "#api/_routes/console/enrollment/summary.js";
import { enrollmentRequestsCount } from "#api/_routes/console/enrollment-requests/count.js";
import { enrollmentRequestsDecide } from "#api/_routes/console/enrollment-requests/decide.js";
import { enrollmentRequests } from "#api/_routes/console/enrollment-requests.js";
import { entryEnd } from "#api/_routes/console/entry/end.js";
import { entryStart } from "#api/_routes/console/entry/start.js";
import { entryCurrent } from "#api/_routes/console/entry.js";
import { firstPassword } from "#api/_routes/console/first-password.js";
import { graduates } from "#api/_routes/console/graduates.js";
import { groupsDelete } from "#api/_routes/console/groups/delete.js";
import { groups } from "#api/_routes/console/groups.js";
import { materials } from "#api/_routes/console/materials.js";
import { me } from "#api/_routes/console/me.js";
import { memosHide } from "#api/_routes/console/memos/hide.js";
import { memos } from "#api/_routes/console/memos.js";
import { orgInfoConfirm } from "#api/_routes/console/org-info/confirm.js";
import { orgInfo } from "#api/_routes/console/org-info.js";
import { proxyEnd } from "#api/_routes/console/proxy/end.js";
import { proxyStart } from "#api/_routes/console/proxy/start.js";
import { proxyTenants } from "#api/_routes/console/proxy/tenants.js";
import { schoolYearRolloverPreview } from "#api/_routes/console/school-year/rollover/preview.js";
import { schoolYearRollover } from "#api/_routes/console/school-year/rollover.js";
import { schoolYearStatus } from "#api/_routes/console/school-year.js";
import { serviceStatus } from "#api/_routes/console/service-status.js";
import { studentsDetail } from "#api/_routes/console/students/detail.js";
import { studentsEnrollment } from "#api/_routes/console/students/enrollment.js";
import { studentsEnrollmentHistory } from "#api/_routes/console/students/enrollment-history.js";
import { studentsExtraClassesDelete } from "#api/_routes/console/students/extra-classes/delete.js";
import { studentsExtraClasses } from "#api/_routes/console/students/extra-classes.js";
import { studentsFlag } from "#api/_routes/console/students/flag.js";
import { studentsHistory } from "#api/_routes/console/students/history.js";
import { studentOverview } from "#api/_routes/console/students/overview.js";
import { students } from "#api/_routes/console/students.js";
import { teachersAccounts } from "#api/_routes/console/teachers/accounts.js";
import { teachersAssignments } from "#api/_routes/console/teachers/assignments.js";
import { teachersConnectPreview } from "#api/_routes/console/teachers/connect-preview.js";
import { teachersDelete } from "#api/_routes/console/teachers/delete.js";
import { teachersImport } from "#api/_routes/console/teachers/import.js";
import { teachersImportPreview } from "#api/_routes/console/teachers/import-preview.js";
import { teachersIssue } from "#api/_routes/console/teachers/issue.js";
import { teachersList } from "#api/_routes/console/teachers/list.js";
import { teachersName } from "#api/_routes/console/teachers/name.js";
import { teachersRegister } from "#api/_routes/console/teachers/register.js";
import { teachersReissue } from "#api/_routes/console/teachers/reissue.js";
import { teachersStatus } from "#api/_routes/console/teachers/status.js";
import { teachersUnissued } from "#api/_routes/console/teachers/unissued.js";

export const consoleApp = consoleFactory
  .createApp()
  .route("/admission-coaching", admissionCoaching)
  .route("/assign-pool", assignPool)
  .route("/change-password", changePassword)
  .route("/classes", classes)
  .route("/classes/capacity", classesCapacity)
  .route("/classes/delete", classesDelete)
  .route("/coaching", coaching)
  .route("/coaching/print-log", coachingPrintLog)
  .route("/coaching/report", coachingReport)
  .route("/coaching/service", coachingService)
  .route("/coaching/students", coachingStudents)
  .route("/counsel-status", counselStatus)
  .route("/dashboard", dashboard)
  .route("/enrollment-requests", enrollmentRequests)
  .route("/enrollment-requests/count", enrollmentRequestsCount)
  .route("/enrollment-requests/decide", enrollmentRequestsDecide)
  .route("/enrollment/export", enrollmentExport)
  .route("/enrollment/summary", enrollmentSummary)
  .route("/entry", entryCurrent)
  .route("/entry/end", entryEnd)
  .route("/entry/start", entryStart)
  .route("/first-password", firstPassword)
  .route("/graduates", graduates)
  .route("/groups", groups)
  .route("/groups/delete", groupsDelete)
  .route("/materials", materials)
  .route("/me", me)
  .route("/memos", memos)
  .route("/memos/hide", memosHide)
  .route("/org-info", orgInfo)
  .route("/org-info/confirm", orgInfoConfirm)
  .route("/proxy/end", proxyEnd)
  .route("/proxy/start", proxyStart)
  .route("/proxy/tenants", proxyTenants)
  .route("/school-year", schoolYearStatus)
  .route("/school-year/rollover", schoolYearRollover)
  .route("/school-year/rollover/preview", schoolYearRolloverPreview)
  .route("/service-status", serviceStatus)
  .route("/students", students)
  .route("/students/detail", studentsDetail)
  .route("/students/enrollment", studentsEnrollment)
  .route("/students/enrollment-history", studentsEnrollmentHistory)
  .route("/students/extra-classes", studentsExtraClasses)
  .route("/students/extra-classes/delete", studentsExtraClassesDelete)
  .route("/students/flag", studentsFlag)
  .route("/students/history", studentsHistory)
  .route("/students/overview", studentOverview)
  .route("/teachers/accounts", teachersAccounts)
  .route("/teachers/assignments", teachersAssignments)
  .route("/teachers/connect-preview", teachersConnectPreview)
  .route("/teachers/delete", teachersDelete)
  .route("/teachers/import", teachersImport)
  .route("/teachers/import-preview", teachersImportPreview)
  .route("/teachers/issue", teachersIssue)
  .route("/teachers/list", teachersList)
  .route("/teachers/name", teachersName)
  .route("/teachers/register", teachersRegister)
  .route("/teachers/reissue", teachersReissue)
  .route("/teachers/status", teachersStatus)
  .route("/teachers/unissued", teachersUnissued);
