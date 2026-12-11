// TableBlock 구조 변경(셀/행/열)을 순수 함수로 분리 — TableBlockEditor.tsx가
// 이 함수들을 그대로 소비하고, TableBlockEditor.test.tsx(옛 scripts/verify-admission-table-editor.mjs)
// 도 React/DOM 없이 이 함수들만 직접 import해서 로직을 단언한다(컴포넌트를
// 렌더하지 않고도 "열 추가 시 전 행 길이가 함께 맞춰지는지" 같은 구조적
// 불변식을 검증할 수 있다).

import {
  defaultNewColumnRole,
  getCellKind,
} from "@/components/admission/admissionLayout";
import { emptyCellForKind } from "@/components/admission/editor/tableEditorValidation";
import type { Cell, Column, TableBlock } from "@/lib/admissionDoc";

export function updateCell(
  block: TableBlock,
  rowIdx: number,
  colIdx: number,
  nextCellValue: Cell,
): TableBlock {
  const nextRows = block.rows.map((row, r) =>
    r === rowIdx
      ? row.map((cell, c) => (c === colIdx ? nextCellValue : cell))
      : row,
  );
  return { ...block, rows: nextRows };
}

export function updateColumnField(
  block: TableBlock,
  colIdx: number,
  field: keyof Column,
  fieldValue: unknown,
): TableBlock {
  const nextColumns = block.columns.map((col, c) =>
    c === colIdx ? { ...col, [field]: fieldValue } : col,
  );
  return { ...block, columns: nextColumns };
}

// 새 컬럼의 기본 role은 admissionLayout.js의 defaultNewColumnRole(variant)
// (variant별 알려진 role 목록의 마지막 항목 — 대개 "늘어나는" 종류)를
// 쓴다. 자유 문자열(예: 이전의 `col${n}`)을 쓰지 않는 이유: 그러면 항상
// "알려지지 않은 role" 경고가 뜨고 편집기가 badge/chips를 못 고른다.
export function addColumn(block: TableBlock): TableBlock {
  const role = defaultNewColumnRole(block.variant);
  const kind = getCellKind(block.variant, role);
  const nextColumns = [...block.columns, { role, label: "새 컬럼" }];
  const nextRows = block.rows.map((row) => [...row, emptyCellForKind(kind)]);
  return { ...block, columns: nextColumns, rows: nextRows };
}

// 컬럼 수 고정 여부는 이 함수가 판단하지 않는다 — 호출부(TableBlockEditor)가
// tableEditorValidation.getColumnMutationBlockReason으로 미리 막는다. 이
// 함수는 순수 구조 변경만 한다(마지막 컬럼 삭제 방지만 자체 가드).
export function removeColumn(block: TableBlock, colIdx: number): TableBlock {
  if (block.columns.length <= 1) return block;
  const nextColumns = block.columns.filter((_, c) => c !== colIdx);
  const nextRows = block.rows.map((row) => row.filter((_, c) => c !== colIdx));
  return { ...block, columns: nextColumns, rows: nextRows };
}

export function addRow(block: TableBlock): TableBlock {
  const nextRow = block.columns.map((col) =>
    emptyCellForKind(getCellKind(block.variant, col.role)),
  );
  return { ...block, rows: [...block.rows, nextRow] };
}

export function removeRow(block: TableBlock, rowIdx: number): TableBlock {
  return { ...block, rows: block.rows.filter((_, r) => r !== rowIdx) };
}

export function moveRow(
  block: TableBlock,
  rowIdx: number,
  delta: number,
): TableBlock {
  const targetIdx = rowIdx + delta;
  if (targetIdx < 0 || targetIdx >= block.rows.length) return block;
  const nextRows = block.rows.slice();
  const [moved] = nextRows.splice(rowIdx, 1);
  // targetIdx가 범위 안이라는 위 가드로 rowIdx도 block.rows 범위 안임이
  // 보장된다(delta는 ±1, 호출부는 항상 유효한 행 인덱스를 넘긴다).
  nextRows.splice(targetIdx, 0, moved!);
  return { ...block, rows: nextRows };
}

// ── recruitExact 2단 헤더(groups/fixedColumnCount) 편집 ──────────────
// 열 자체는 컬럼 수 고정 프로브(getColumnMutationBlockReason)가 이미
// 막아준다 — 여기서는 groups[].count/fixedColumnCount를 자유롭게
// 조정하게 해주고, sum(groups.count)+fixedColumnCount===columns.length
// 불변식 위반 여부는 validateBlocks가(TableBlockEditor의 검증 배너를
// 통해) 실시간으로 알려준다. "몇 개가 비는지/남는지"는 그 에러 문자열
// (admissionDoc.js: "groups 합(...) + fixedColumnCount(...)가
// columns.length(...)와 다릅니다")이 이미 담고 있어 여기서 따로
// 계산하지 않는다.
type TableGroup = NonNullable<TableBlock["groups"]>[number];

export function updateGroupField(
  block: TableBlock,
  groupIdx: number,
  field: keyof TableGroup,
  fieldValue: unknown,
): TableBlock {
  const nextGroups = (block.groups || []).map((g, i) =>
    i === groupIdx ? { ...g, [field]: fieldValue } : g,
  );
  return { ...block, groups: nextGroups };
}

export function addGroup(block: TableBlock): TableBlock {
  // count:0으로 시작 — 추가 자체는 불변식을 절대 깨지 않는다(합계 불변).
  // 실제 컬럼을 그 그룹에 배정하는 건 이번 범위 밖(열 자체는 여전히
  // 고정) — 관리자가 count를 조정하면서 검증 배너로 맞춰야 한다.
  const nextGroups = [...(block.groups || []), { name: "새 그룹", count: 0 }];
  return { ...block, groups: nextGroups };
}

export function removeGroup(block: TableBlock, groupIdx: number): TableBlock {
  const nextGroups = (block.groups || []).filter((_, i) => i !== groupIdx);
  return { ...block, groups: nextGroups };
}

export function updateFixedColumnCount(
  block: TableBlock,
  value: number,
): TableBlock {
  return { ...block, fixedColumnCount: value };
}
