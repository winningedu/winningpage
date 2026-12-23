export interface HomeColumnBox {
  id: string | number;
  kind: "video" | "column";
  title: string;
  date: string;
  category?: string;
  thumbnailUrl?: string;
  videoId?: string;
  durationLabel?: string;
}
