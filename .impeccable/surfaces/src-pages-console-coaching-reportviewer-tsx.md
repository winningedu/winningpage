---

version: 1
slug: "src-pages-console-coaching-reportviewer-tsx"
primary_target: "apps/web/src/pages/console/coaching/ReportViewer.tsx"
related_targets: []
---

# Surface: teacher console report viewer (리포트 보기)

Scope: `apps/web/src/pages/console/coaching/ReportViewer.tsx` dialog. Mode: read. Audience: 담임 선생님, 전체 관리자, 본사 대행, before and during a consultation. Task: see the key summary first, jump to any part of a long report, then read. Body components stay the student's own (PRODUCT.md). Constraints: view-only, viewer-name watermark, print and context menu blocked, access log per view, diagnosis PDF save stays.

## Direction contract

THESIS: A reading desk with margins: the student's report sits in a calm centre column while its summary lives in the left margin and its map in the right margin. Refuses the default of one long full-width scroll with a title on top.
OWN-WORLD: The console's own tokens only: white sheet, primary navy #013262 for the active state and margin rules, ink #191d23, ink-sub #6b6b6b, hairline #ececec, surface-muted #f5f5f7, Pretendard. Margin notes are stacked label and value pairs split by hairlines, the headline number in navy; no side bars.
STORY: The teacher sees whose report and which row it is, reads the headline numbers and the first fix in the left margin, picks 설계 or 결과, jumps by the right contents rail, and reads at a real measure.
FIRST VIEWPORT: Header row: title first with a meta line under it (service and the row facts), 설계/결과 segmented control, 닫기 (and PDF 저장 for 학습진단). Below, three columns: left margin 15rem summary notes, centre body at the student page's own width (text reports 45rem), right 14rem contents rail with the current section highlighted. Watermark: a few faint diagonal marks over the whole sheet.
FORM: margin-notes, position 6 on my ordered list of 7, seed: 874fcfd6d971e29d.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
