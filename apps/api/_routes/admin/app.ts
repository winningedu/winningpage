// 관리자 영역 앱. 루트 앱(apps/api/_routes/app.ts)이 .route("/api/admin", admin) 으로 붙인다.
// 도메인 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { createAdminApp } from "#api/_lib/hono/admin.js";
import { accessLogs } from "#api/_routes/admin/access-logs.js";
import { admission } from "#api/_routes/admin/admission.js";
import { aiTelemetry } from "#api/_routes/admin/ai-telemetry.js";
import { aiTelemetryPricing } from "#api/_routes/admin/ai-telemetry-pricing.js";
import { columnImport } from "#api/_routes/admin/column-import.js";
import { coupons } from "#api/_routes/admin/coupons.js";
import { growthGrant } from "#api/_routes/admin/growth-grant.js";
import { growthRecover } from "#api/_routes/admin/growth-recover.js";
import { growthReports } from "#api/_routes/admin/growth-reports.js";
import { homeSectionCopy } from "#api/_routes/admin/home-section-copy.js";
import { hqDashboard } from "#api/_routes/admin/hq-dashboard.js";
import { inquiryGrant } from "#api/_routes/admin/inquiry-grant.js";
import { inquiryRecover } from "#api/_routes/admin/inquiry-recover.js";
import { inquirySessions } from "#api/_routes/admin/inquiry-sessions.js";
import { inviteMember } from "#api/_routes/admin/invite-member.js";
import { knowledgeBulk } from "#api/_routes/admin/knowledge-bulk.js";
import { knowledgeDedupe } from "#api/_routes/admin/knowledge-dedupe.js";
import { knowledgeEval } from "#api/_routes/admin/knowledge-eval.js";
import { knowledgeItems } from "#api/_routes/admin/knowledge-items.js";
import { knowledgeSearch } from "#api/_routes/admin/knowledge-search.js";
import { learningDiagnosis } from "#api/_routes/admin/learning-diagnosis.js";
import { manualRefunds } from "#api/_routes/admin/manual-refunds.js";
import { me } from "#api/_routes/admin/me.js";
import { members } from "#api/_routes/admin/members.js";
import { membersDetail } from "#api/_routes/admin/members-detail.js";
import { mentorApplications } from "#api/_routes/admin/mentor-applications.js";
import { mentorApplicationsDetail } from "#api/_routes/admin/mentor-applications-detail.js";
import { premiumBook } from "#api/_routes/admin/premium-book.js";
import { premiumDesignations } from "#api/_routes/admin/premium-designations.js";
import { premiumMaterials } from "#api/_routes/admin/premium-materials.js";
import { products } from "#api/_routes/admin/products.js";
import { qna } from "#api/_routes/admin/qna.js";
import { refundRequests } from "#api/_routes/admin/refund-requests.js";
import { revenue } from "#api/_routes/admin/revenue.js";
import { revenuePending } from "#api/_routes/admin/revenue-pending.js";
import { revenueServices } from "#api/_routes/admin/revenue-services.js";
import { roles } from "#api/_routes/admin/roles.js";
import { rolesDetail } from "#api/_routes/admin/roles-detail.js";
import { salesAdjustments } from "#api/_routes/admin/sales-adjustments.js";
import { sections } from "#api/_routes/admin/sections.js";
import { selfevalGrant } from "#api/_routes/admin/selfeval-grant.js";
import { selfevalRecover } from "#api/_routes/admin/selfeval-recover.js";
import { selfevalSessions } from "#api/_routes/admin/selfeval-sessions.js";
import { sendMessage } from "#api/_routes/admin/send-message.js";
import { serviceCreditAdjust } from "#api/_routes/admin/service-credit-adjust.js";
import { serviceCreditSummary } from "#api/_routes/admin/service-credit-summary.js";
import { settlements } from "#api/_routes/admin/settlements.js";
import { staff } from "#api/_routes/admin/staff.js";
import { staffDetail } from "#api/_routes/admin/staff-detail.js";
import { students } from "#api/_routes/admin/students.js";
import { tenantOptions } from "#api/_routes/admin/tenant-options.js";
import { tenants } from "#api/_routes/admin/tenants.js";
import { tenantsDetail } from "#api/_routes/admin/tenants-detail.js";
import { tenantsPurge } from "#api/_routes/admin/tenants-purge.js";
import { tenantsSchoolAdmins } from "#api/_routes/admin/tenants-school-admins.js";
import { tenantsStudents } from "#api/_routes/admin/tenants-students.js";
import { uploads } from "#api/_routes/admin/uploads.js";
import { uploadsPreview } from "#api/_routes/admin/uploads-preview.js";
import { webAnalytics } from "#api/_routes/admin/web-analytics.js";

export const admin = createAdminApp()
  .route("/access-logs", accessLogs)
  .route("/admission", admission)
  .route("/ai-telemetry", aiTelemetry)
  .route("/ai-telemetry-pricing", aiTelemetryPricing)
  .route("/column-import", columnImport)
  .route("/coupons", coupons)
  .route("/growth-grant", growthGrant)
  .route("/growth-recover", growthRecover)
  .route("/growth-reports", growthReports)
  .route("/home-section-copy", homeSectionCopy)
  .route("/inquiry-grant", inquiryGrant)
  .route("/inquiry-recover", inquiryRecover)
  .route("/inquiry-sessions", inquirySessions)
  .route("/invite-member", inviteMember)
  .route("/knowledge-bulk", knowledgeBulk)
  .route("/knowledge-dedupe", knowledgeDedupe)
  .route("/knowledge-eval", knowledgeEval)
  .route("/knowledge-items", knowledgeItems)
  .route("/knowledge-search", knowledgeSearch)
  .route("/learning-diagnosis", learningDiagnosis)
  .route("/members", members)
  .route("/members", membersDetail)
  .route("/mentor-applications", mentorApplications)
  .route("/mentor-applications", mentorApplicationsDetail)
  .route("/premium-book", premiumBook)
  .route("/premium-designations", premiumDesignations)
  .route("/premium-materials", premiumMaterials)
  .route("/products", products)
  .route("/qna", qna)
  .route("/manual-refunds", manualRefunds)
  .route("/refund-requests", refundRequests)
  .route("/revenue", revenue)
  .route("/revenue", revenuePending)
  .route("/revenue", revenueServices)
  .route("/roles", roles)
  .route("/roles", rolesDetail)
  .route("/sales-adjustments", salesAdjustments)
  .route("/sections", sections)
  .route("/selfeval-grant", selfevalGrant)
  .route("/selfeval-recover", selfevalRecover)
  .route("/selfeval-sessions", selfevalSessions)
  .route("/send-message", sendMessage)
  .route("/settlements", settlements)
  .route("/service-credit-adjust", serviceCreditAdjust)
  .route("/service-credit-summary", serviceCreditSummary)
  .route("/staff", staff)
  .route("/staff", staffDetail)
  .route("/tenant-options", tenantOptions)
  // /tenants 는 글자 그대로인 경로를 가진 앱을 /:id 가 있는 tenantsDetail 보다 먼저 붙인다. 순서가 바뀌면 /:id 의 405 가 그 경로를 가로챈다(apps/api/_routes/admin/tenants.routing.test.ts).
  .route("/tenants", tenants)
  .route("/tenants", tenantsPurge)
  .route("/tenants", tenantsSchoolAdmins)
  .route("/tenants", tenantsStudents)
  .route("/tenants", tenantsDetail)
  .route("/uploads", uploads)
  .route("/uploads", uploadsPreview)
  .route("/web-analytics", webAnalytics)
  .route("/hq-dashboard", hqDashboard)
  .route("/me", me)
  .route("/students", students);
