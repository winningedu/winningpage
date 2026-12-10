// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { admissionCoaching } from "./admission-coaching.js";
import { assignPool } from "./assign-pool.js";
import { changePassword } from "./change-password.js";
import { classesCapacity } from "./classes/capacity.js";
import { classesDelete } from "./classes/delete.js";
import { classes } from "./classes.js";
import { coachingPrintLog } from "./coaching/print-log.js";
import { coachingReport } from "./coaching/report.js";
import { coachingService } from "./coaching/service.js";
import { coachingStudents } from "./coaching/students.js";
import { coaching } from "./coaching.js";
import { counselStatus } from "./counsel-status.js";
import { dashboard } from "./dashboard.js";
import { enrollmentExport } from "./enrollment/export.js";
import { enrollmentSummary } from "./enrollment/summary.js";
import { enrollmentRequestsCount } from "./enrollment-requests/count.js";
import { enrollmentRequestsDecide } from "./enrollment-requests/decide.js";
import { enrollmentRequests } from "./enrollment-requests.js";
import { firstPassword } from "./first-password.js";
import { graduates } from "./graduates.js";
import { groupsDelete } from "./groups/delete.js";
import { groups } from "./groups.js";
import { me } from "./me.js";
import { memosHide } from "./memos/hide.js";
import { memos } from "./memos.js";
import { orgInfoConfirm } from "./org-info/confirm.js";
import { orgInfo } from "./org-info.js";
import { proxyEnd } from "./proxy/end.js";
import { proxyStart } from "./proxy/start.js";
import { proxyTenants } from "./proxy/tenants.js";
import { schoolYearRolloverPreview } from "./school-year/rollover/preview.js";
import { schoolYearRollover } from "./school-year/rollover.js";
import { schoolYearStatus } from "./school-year.js";
import { serviceStatus } from "./service-status.js";
import { studentsDetail } from "./students/detail.js";
import { studentsEnrollment } from "./students/enrollment.js";
import { studentsEnrollmentHistory } from "./students/enrollment-history.js";
import { studentsExtraClassesDelete } from "./students/extra-classes/delete.js";
import { studentsExtraClasses } from "./students/extra-classes.js";
import { studentsFlag } from "./students/flag.js";
import { studentsHistory } from "./students/history.js";
import { students } from "./students.js";
import { teachersAccounts } from "./teachers/accounts.js";
import { teachersAssignments } from "./teachers/assignments.js";
import { teachersConnectPreview } from "./teachers/connect-preview.js";
import { teachersDelete } from "./teachers/delete.js";
import { teachersImport } from "./teachers/import.js";
import { teachersImportPreview } from "./teachers/import-preview.js";
import { teachersIssue } from "./teachers/issue.js";
import { teachersList } from "./teachers/list.js";
import { teachersName } from "./teachers/name.js";
import { teachersRegister } from "./teachers/register.js";
import { teachersReissue } from "./teachers/reissue.js";
import { teachersStatus } from "./teachers/status.js";
import { teachersUnissued } from "./teachers/unissued.js";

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
  .route("/first-password", firstPassword)
  .route("/graduates", graduates)
  .route("/groups", groups)
  .route("/groups/delete", groupsDelete)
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
