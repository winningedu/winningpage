import type { z } from "zod";
import {
  type ColumnRow,
  formatDate,
  getDisplayDate,
  getThumbnailUrl,
} from "@/pages/column/columnData";
import { getVideoId } from "@/pages/column/kind";
import type { galleriesItem } from "../../../shared/site/galleries.js";
import type { HomeColumnBox } from "./types";

// 홈 칼럼 박스(W1 M13~M16) 데이터 변환. 결정 22: 카테고리 '교육청소식' 글은 홈 박스에서 뺀다.
const EXCLUDED_CATEGORY = "교육청소식";
const MAX_BOXES = 4;

function time(row: ColumnRow) {
  return new Date(getDisplayDate(row) || 0).getTime();
}

/** 교육청소식을 빼고, 추천 글 먼저 그다음 최신순으로 4건. */
export function pickHomeColumns(rows: ColumnRow[]): ColumnRow[] {
  return rows
    .filter((row) => row.category !== EXCLUDED_CATEGORY)
    .sort(
      (a, b) =>
        Number(b.is_featured === true) - Number(a.is_featured === true) ||
        time(b) - time(a),
    )
    .slice(0, MAX_BOXES);
}

/** 초를 mm:ss로. 값이 없거나 0 이하이면 null(재생 시간 칩을 그리지 않는다). */
export function formatDuration(
  seconds: number | null | undefined,
): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0)
    return null;
  const total = Math.floor(seconds);
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

// 서버가 준 행의 null 칸을 비워 둔 ColumnRow 로 바꾼다(ColumnRow 는 값이 없는 칸을 키째 뺀다).
export function toColumnRow(item: z.output<typeof galleriesItem>): ColumnRow {
  const { category, content, image_url, published_at, created_at, ...rest } =
    item;
  return {
    ...rest,
    id: item.id,
    title: item.title,
    ...(category !== null ? { category } : {}),
    ...(content !== null ? { content } : {}),
    ...(image_url !== null ? { image_url } : {}),
    ...(published_at !== null ? { published_at } : {}),
    ...(created_at !== null ? { created_at } : {}),
  };
}

export function toHomeColumnBox(row: ColumnRow): HomeColumnBox {
  // 영상 판단은 칼럼 게시판과 같은 getVideoId(사이트 columnVideo 스위치 포함)를 쓴다.
  const videoId = getVideoId(row);
  const registered = getThumbnailUrl(row);
  const thumbnailUrl =
    registered ||
    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");
  const duration = videoId
    ? formatDuration(row.video_duration_seconds as number | null | undefined)
    : null;

  return {
    id: row.id,
    kind: videoId ? "video" : "column",
    title: row.title ?? "",
    date: formatDate(getDisplayDate(row)).replaceAll("-", "."),
    ...(row.category ? { category: row.category } : {}),
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(videoId ? { videoId } : {}),
    ...(duration ? { durationLabel: duration } : {}),
  };
}
