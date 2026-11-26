import type { ImgHTMLAttributes } from "react";
import { saveFile } from "../cloud/downloads";

// Ảnh trong kho tài sản của artifact đọc thẳng bằng thẻ <img> (cùng nguồn với trang).
type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string | undefined };

export function PhotoImg({ src, alt = "", ...rest }: Props) {
  return <img {...rest} src={src || undefined} alt={src ? alt : ""} />;
}

/** Tải ảnh về máy qua hộp thoại lưu file của Claude. */
export async function downloadPhoto(src: string, filename: string): Promise<void> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(String(res.status));
  await saveFile(filename, await res.blob());
}
