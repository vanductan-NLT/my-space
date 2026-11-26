import type { PhotoRow } from "sotap/lib/types";

/** Ảnh nằm trong kho tài sản của artifact (/_blob/<id>). Địa chỉ Vercel Blob cũ không mở được ở đây. */
export const photoSrc = (p: PhotoRow): string => (p.url.startsWith("/_blob/") ? p.url : "");
