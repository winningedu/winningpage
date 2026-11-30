// 콘솔 영역 앱. 루트 앱(api/_routes/app.ts)이 .route("/api/console", consoleApp) 으로 붙인다.
// 라우트마다 하위 앱을 여기서 .route() 로 잇는다. Hono 로 옮긴 경로는 vercel.json 에서 /api/app 진입 함수로 보낸다(api/_routes/app.test.ts 가 본다).

import { consoleFactory } from "../../_lib/hono/factory.js";
import { me } from "./me.js";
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
  .route("/me", me)
  .route("/teachers/name", teachersName)
  .route("/teachers/import-preview", teachersImportPreview)
  .route("/teachers/import", teachersImport)
  .route("/teachers/list", teachersList)
  .route("/teachers/connect-preview", teachersConnectPreview)
  .route("/teachers/issue", teachersIssue)
  .route("/teachers/register", teachersRegister)
  .route("/teachers/delete", teachersDelete)
  .route("/teachers/assignments", teachersAssignments)
  .route("/teachers/unissued", teachersUnissued)
  .route("/teachers/status", teachersStatus)
  .route("/teachers/reissue", teachersReissue)
  .route("/teachers/accounts", teachersAccounts);
