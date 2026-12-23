// W11 학생불러오기-일괄설정. 교사 콘솔 /teacher/import. 담임은 셸(ConsoleLayout)이 막는다.
// 휴대폰(768 미만)에서는 ① 명단 엑셀과 ③ 일괄 변경을 그리지 않고 그룹 관리만 보인다(결정 8).
// ① 은 엑셀을 브라우저에서 읽어 ③ 입력칸에 줄로 채운다(결정 50). 맞춤은 ③ 미리보기가 한다.

import { useState } from "react";
import { site } from "@/config/site";
import { useIsMobile } from "@/hooks/use-mobile";
import Dropzone from "@/pages/console/import-setup/Dropzone";
import GroupManager from "@/pages/console/import-setup/GroupManager";
import RolloverSection from "@/pages/console/import-setup/RolloverSection";
import { readRosterLines } from "@/pages/console/import-setup/rosterFile";
import TemplateLink from "@/pages/console/import-setup/TemplateLink";
import PageHeader from "@/pages/console/PageHeader";
import { useToast } from "@/pages/console/Toast";

export default function ImportSetupPage() {
  const toast = useToast();
  const [text, setText] = useState("");
  const mobile = useIsMobile();

  const readFile = async (file: File) => {
    try {
      setText(await readRosterLines(file));
    } catch (e) {
      toast.show({ tone: "Error", message: (e as Error).message });
    }
  };

  return (
    <>
      <PageHeader
        title="학생불러오기-일괄설정"
        subtitle="명단 엑셀 올리기, 학년도 전환, 그룹 관리"
        mobileSubtitle="그룹 관리"
        notice="명단 엑셀 올리기와 학년도 전환은 PC나 태블릿에서 할 수 있어요"
      />
      <div className="flex max-w-content flex-col gap-5 px-4 md:px-8 lg:px-12">
        {!mobile && (
          <div className="flex flex-col gap-5">
            <p className="text-app-body font-medium text-ink-danger">
              (주의) 신규반 이외는 기존의 학생명단이 변경될수 있어 업로드 실행시
              주의가 필요합니다
            </p>
            <section className="flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <h2 className="flex-1 text-lg font-semibold tracking-[-0.02em] text-ink-strong">
                  ① 명단 엑셀 올리기
                </h2>
                <TemplateLink
                  file="student-roster.xlsx"
                  downloadName={`${site.brandName}_학생불러오기_샘플.xlsx`}
                />
              </div>
              <Dropzone
                accept=".xlsx,.xls,.csv"
                onFile={(f) => void readFile(f)}
              />
            </section>
            <RolloverSection text={text} onTextChange={setText} />
          </div>
        )}
        <GroupManager />
      </div>
    </>
  );
}
