// Bản tab Ảnh cho artifact: ảnh lưu trong kho tài sản của artifact, tải về qua hộp thoại lưu file của Claude.
"use client";

import { useEffect, useRef, useState } from "react";
import { nowIso } from "@/lib/actions";
import { compressImage } from "@/lib/imageCompress";
import type { PhotoRow } from "@/lib/types";
import { useData } from "./DataProvider";
import { Icon } from "sotap/components/Icon";
import { useNav } from "sotap/components/nav";
import { PageHead } from "sotap/components/PageHead";
import { PhotoCompare } from "sotap/components/photos/PhotoCompare";
import { PhotoImg, downloadPhoto } from "./PhotoImg";
import { photoSrc } from "./photoSrc";
import { getAssets } from "../cloud/runtime";
import { useI18n } from "./Prefs";
import { useToast } from "sotap/components/Toast";

type Busy = "" | "nen" | "tai";
type Tr = <T>(vi: T, en: T) => T;

/** Đổi lỗi kỹ thuật thành câu người dùng hiểu và biết làm gì tiếp. */
async function diagnose(e: unknown, t: Tr): Promise<string> {
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "";
  const m = e instanceof Error ? e.message : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
  if (code === "too_large") return t("Ảnh quá lớn (trên 20 MB). Chọn ảnh khác.", "The photo is too large (over 20 MB). Pick another one.");
  if (code === "quota_or_state") return t("Kho ảnh của artifact đã đầy. Xoá bớt ảnh cũ rồi thử lại.", "The artifact's photo storage is full. Remove some old photos and try again.");
  if (code === "rate_limited") return t("Tải lên quá nhanh, chờ một chút rồi thử lại.", "Uploading too fast, wait a moment and try again.");
  if (code === "unsupported_type") return t("Định dạng ảnh này chưa hỗ trợ. Dùng JPG hoặc PNG.", "This image format isn't supported. Use JPG or PNG.");
  if (/decode|bitmap|image/i.test(m)) return t("Không đọc được ảnh này. Thử chụp lại.", "Couldn't read this image. Try taking it again.");
  return m ? t(`Không tải ảnh lên được: ${m}`, `Couldn't upload the photo: ${m}`) : t("Không tải ảnh lên được, thử lại.", "Couldn't upload the photo, try again.");
}

/** Tab Ảnh: chụp ngay trong app có khung canh người, hoặc chọn file; mỗi ngày một ảnh; lưới theo ngày và màn so sánh. */
export function PhotosTab() {
  const { t, full, short } = useI18n();
  const { data, mutate, blob: blobKind, blobProblem } = useData();
  const { today } = useNav();
  const toast = useToast();
  const pick = useRef<HTMLInputElement>(null);
  const native = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<PhotoRow | null>(null);
  const [dragging, setDragging] = useState(false);

  const photos = [...data.photos].sort((a, b) => (a.date < b.date ? 1 : -1));
  const todayPhoto = photos.find((p) => p.date === today);

  // Phím trên máy tính khi đang xem ảnh lớn: Esc đóng, mũi tên trái sang ảnh cũ hơn, mũi tên phải sang ảnh mới hơn.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const i = photos.findIndex((p) => p.date === open.date);
      if (e.key === "Escape") setOpen(null);
      else if (e.key === "ArrowLeft" && photos[i + 1]) setOpen(photos[i + 1]);
      else if (e.key === "ArrowRight" && photos[i - 1]) setOpen(photos[i - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Tải ảnh đã nén lên và ghi địa chỉ vào tab Photos. */
  async function save(blob: Blob) {
    setError("");
    try {
      setBusy("tai");
      const assets = await getAssets();
      if (!assets) throw new Error(t("Chỉ chủ artifact mới lưu được ảnh.", "Only the artifact owner can save photos."));
      const r = await assets.upload(blob, { type: blob.type || "image/jpeg" });
      const url = `/_blob/${r.id}`;
      mutate({ photos: [{ date: today, url, note: "", uploadedAt: nowIso() }] });
      toast(t("Đã lưu ảnh hôm nay", "Today's photo saved"));
    } catch (e) {
      setError(await diagnose(e, t));
    } finally {
      setBusy("");
    }
  }

  /** Ảnh chọn từ máy hoặc từ app camera của điện thoại: nén rồi tải lên. */
  async function fromFile(file: File) {
    setError("");
    try {
      setBusy("nen");
      await save(await compressImage(file));
    } catch (e) {
      setError(await diagnose(e, t));
      setBusy("");
    }
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void fromFile(f);
  };

  // Chưa có Blob store thì chưa lưu được ảnh: báo ngay thay vì để người dùng chụp xong mới biết.
  const notReady = blobKind === "none";

  // Trong artifact trang không dùng camera trực tiếp được: mở camera của điện thoại qua ô chọn file
  // (trên máy tính là hộp chọn ảnh).
  const startCapture = () => native.current?.click();

  // Máy tính: kéo thả file ảnh vào khung chụp để tải lên.
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (busy !== "" || notReady) return;
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
    if (f) void fromFile(f);
    else setError(t("Hãy thả một file ảnh (JPG, PNG, HEIC...).", "Please drop an image file (JPG, PNG, HEIC...)."));
  };

  return (
    <>
      <PageHead
        eyebrow={photos.length > 0 ? t(`${photos.length} ảnh`, `${photos.length} photos`) : undefined}
        title={t("Ảnh tiến độ", "Progress photos")}
        sub={t("Mỗi ngày một ảnh sau khi tập, để thấy cơ thể thay đổi.", "One photo a day after training, to see your body change.")}
      />

      <div className="pgrid">
        <div className="col">
          <section
            className={`card t-up stack${dragging ? " drop" : ""}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="banner">
              <Icon name="photos" size={20} className="c-violet" />
              <span>
                <b>{t("Chụp cho đúng:", "Shoot it right:")}</b>{" "}
                {t(
                  "cùng góc, cùng ánh sáng, cùng giờ, cùng chỗ đứng mỗi ngày.",
                  "same angle, same light, same time, same spot every day.",
                )}
              </span>
            </div>
            {notReady && (
              <div className="banner warn" role="alert">
                <span>
                  <b>{t("Chưa lưu được ảnh.", "Can't save photos yet.")}</b> {blobProblem}
                </span>
              </div>
            )}
            <input ref={pick} type="file" accept="image/*" hidden onChange={onFile} />
            <input ref={native} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
            <button type="button" className="cta" disabled={busy !== "" || notReady} onClick={startCapture}>
              <Icon name="photos" size={20} weight="fill" />
              {busy === "nen"
                ? t("Đang nén ảnh", "Compressing photo")
                : busy === "tai"
                  ? t("Đang tải lên", "Uploading")
                  : todayPhoto
                    ? t("Chụp lại ảnh hôm nay", "Retake today's photo")
                    : t("Chụp ảnh hôm nay", "Take today's photo")}
            </button>
            <button type="button" className="btn with-icon" disabled={busy !== "" || notReady} onClick={() => pick.current?.click()}>
              <Icon name="upload" size={18} />
              {t("Hoặc chọn ảnh từ máy", "Or choose a photo from your device")}
            </button>
            {error && (
              <p className="err" role="alert">
                {error}
              </p>
            )}
            {todayPhoto && !error && (
              <p className="muted small-note">{t("Hôm nay đã có ảnh. Chụp lại sẽ thay ảnh cũ.", "You already have a photo today. Retaking replaces it.")}</p>
            )}
            <p className="muted small-note dnd-hint">{t("Trên máy tính có thể kéo thả file ảnh vào khung này.", "On a computer you can drag and drop an image file onto this box.")}</p>
          </section>

          {photos.length === 0 ? (
            <div className="card emptycard">
              <Icon name="image" size={44} className="c-violet" />
              <p className="muted">{t("Chưa có ảnh nào. Chụp ảnh đầu tiên để làm mốc.", "No photos yet. Take your first one as a baseline.")}</p>
            </div>
          ) : (
            <section className="card stack">
              <h2 className="h-lg">{t("Các ngày đã chụp", "Photo days")}</h2>
              <div className="photo-grid">
                {photos.map((p) => (
                  <button
                    key={p.date}
                    type="button"
                    className="ph"
                    onClick={() => setOpen(p)}
                    aria-label={t(`Xem ảnh ngày ${full(p.date)}`, `View photo from ${full(p.date)}`)}
                  >
                    <PhotoImg src={photoSrc(p)} alt="" loading="lazy" decoding="async" />
                    <span>{short(p.date)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="col">
          {photos.length >= 2 ? (
            <PhotoCompare photos={photos} />
          ) : (
            photos.length === 1 && <p className="empty">{t("Cần ít nhất hai ảnh để so sánh.", "You need at least two photos to compare.")}</p>
          )}
        </div>
      </div>

      {open && (
        <div className="lightbox" role="dialog" aria-label={t(`Ảnh ngày ${full(open.date)}`, `Photo from ${full(open.date)}`)} onClick={() => setOpen(null)}>
          <PhotoImg src={photoSrc(open)} alt={t(`Ảnh ngày ${full(open.date)}`, `Photo from ${full(open.date)}`)} />
          <span className="cap">
            {full(open.date)} · {t("bấm ra ngoài để đóng", "tap outside to close")}
          </span>
          <button
            type="button"
            className="btn primary dl"
            onClick={(e) => {
              e.stopPropagation();
              downloadPhoto(photoSrc(open), `so-tap-tan-${open.date}.jpg`).catch(() => toast(t("Không tải được ảnh về", "Couldn't download the photo")));
            }}
          >
            <Icon name="download" size={18} weight="bold" />
            {t("Tải ảnh về", "Download photo")}
          </button>
        </div>
      )}

    </>
  );
}
