"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { applyChanges } from "@/lib/changes";
import { PROFILE_DATE, profileChange, profileOf, type Profile } from "@/lib/coach/profile";
import { parseOverrides, type Effort, type Overrides } from "@/lib/overrides";
import { buildLogIndex, type LogIndex } from "@/lib/progression";
import { useI18n } from "./Prefs";
import { SyncEngine, type SyncState } from "@/lib/syncEngine";
import type { AppData, Changes, SessionRow } from "@/lib/types";
import { getAssets } from "../cloud/runtime";
import { getAll, sotapFetcher } from "./cloud-store";
import { SOTAP_RELOAD_EVENT } from "./cloud-store";

// Bản cho Claude artifact: thay /api/data và /api/sync bằng kho dữ liệu của artifact (./cloud-store),
// ảnh lưu trong kho tài sản của artifact. Phần còn lại giữ nguyên như bản web.
//
// Giữ toàn bộ dữ liệu ở client. Mọi thao tác hiện ngay trên màn hình (applyChanges),
// đồng thời đẩy vào hàng đợi lưu (SyncEngine) để gửi lên Sheet theo lô.

export const CACHE_KEY = "sotap-cache-v1";
const LAST_SYNC_KEY = "sotap-lastsync-v1";

type PhotoMode = "blob" | "local";
/** Cách Vercel gắn Blob store: token dài hạn, OIDC (presigned), hoặc chưa có gì. */
export type BlobKind = "token" | "presigned" | "none";

type Ctx = {
  data: AppData;
  logs: LogIndex;
  sessionOf: (date: string) => SessionRow | undefined;
  /** Hồ sơ huấn luyện (mặc định nếu chưa lưu). */
  profile: Profile;
  saveProfile: (p: Profile) => void;
  /** Cảm giác đã chọn cho một bài vào một ngày (nhẹ, vừa, nặng), null nếu chưa chọn. */
  effortOf: (date: string, exerciseId: string) => Effort | null;
  sync: SyncState;
  loadError: string;
  photoMode: PhotoMode;
  blob: BlobKind;
  blobProblem: string;
  mutate: (c: Changes) => void;
  retry: () => void;
};

const DataCtx = createContext<Ctx | null>(null);

export function useData(): Ctx {
  const c = useContext(DataCtx);
  if (!c) throw new Error("useData phải nằm trong DataProvider");
  return c;
}

const lastSyncAt = (): number => {
  try {
    return Number(localStorage.getItem(LAST_SYNC_KEY)) || 0;
  } catch {
    return 0;
  }
};

export function DataProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [data, setData] = useState<AppData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [sync, setSync] = useState<SyncState>({ save: "idle", error: "" });
  const [photoMode, setPhotoMode] = useState<PhotoMode>("blob");
  const [blob, setBlob] = useState<{ kind: BlobKind; problem: string }>({ kind: "token", problem: "" });
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [reload, setReload] = useState(0);
  const dataRef = useRef<AppData | null>(null);
  const lastFetch = useRef(0);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // Khởi động: dựng hàng đợi lưu, vẽ ngay từ bản lưu lần trước, rồi hỏi server.
  useEffect(() => {
    const onState = (s: SyncState) => {
      setSync(s);
      if (s.save === "saved") {
        try {
          safeStorage().setItem(LAST_SYNC_KEY, String(Date.now()));
          if (dataRef.current) safeStorage().setItem(CACHE_KEY, JSON.stringify(dataRef.current));
        } catch {
          /* bỏ qua */
        }
      }
    };
    const eng = new SyncEngine(onState, safeStorage(), sotapFetcher);
    setEngine(eng);
    try {
      const raw = safeStorage().getItem(CACHE_KEY);
      if (raw) setData(applyChanges(JSON.parse(raw) as AppData, eng.overlay()));
    } catch {
      /* bản lưu hỏng: bỏ qua */
    }
    eng.start();

    const onHide = () => eng.flushNow();
    const onOnline = () => eng.retry();
    // Rời màn hình thì gửi ngay; quay lại sau hơn 30 giây và không còn gì chờ lưu thì tải lại số liệu.
    const onVisible = () => {
      if (document.visibilityState === "hidden") eng.flushNow();
      else if (!eng.hasUnsaved() && Date.now() - lastFetch.current > 30_000) setReload((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onHide);
      eng.dispose();
    };
  }, []);

  // Nhập dữ liệu từ Cài đặt của My Space: tải lại.
  useEffect(() => {
    const onReload = () => setReload((n) => n + 1);
    window.addEventListener(SOTAP_RELOAD_EVENT, onReload);
    return () => window.removeEventListener(SOTAP_RELOAD_EVENT, onReload);
  }, []);

  // Tải dữ liệu từ server: lúc mở app, khi quay lại màn hình, và khi bấm thử lại.
  useEffect(() => {
    if (!engine) return;
    let cancelled = false;
    (async () => {
      try {
        const fresh = reload > 0 || Date.now() - lastSyncAt() < 60_000;
        const [loaded, assets] = await Promise.all([getAll(fresh), getAssets()]);
        const j = {
          data: loaded as AppData | undefined,
          meta: {
            photoMode: "blob" as PhotoMode,
            blob: (assets ? "token" : "none") as BlobKind,
            blobProblem: assets ? "" : t("Chỉ chủ artifact (hoặc người được cấp quyền sửa) mới lưu được ảnh.", "Only the artifact owner (or an editor) can save photos."),
          },
        };
        if (cancelled) return;
        lastFetch.current = Date.now();
        setPhotoMode(j.meta?.photoMode ?? "blob");
        setBlob({ kind: j.meta?.blob ?? "token", problem: j.meta?.blobProblem ?? "" });
        try {
          safeStorage().setItem(CACHE_KEY, JSON.stringify(j.data));
        } catch {
          /* bỏ qua */
        }
        setData(applyChanges(j.data, engine.overlay()));
        setLoadError("");
      } catch (e) {
        // Lỗi mạng của trình duyệt là TypeError; mã "offline" và "load-failed" được dịch khi hiển thị.
        if (!cancelled) setLoadError(e instanceof Error && e.message === "no-db" ? "offline" : e instanceof Error ? e.message : "load-failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engine, reload, t]);

  const mutate = useCallback(
    (c: Changes) => {
      setData((d) => (d ? applyChanges(d, c) : d));
      engine?.mutate(c);
    },
    [engine],
  );

  const retry = useCallback(() => {
    if (engine?.hasUnsaved()) engine.retry();
    else setReload((n) => n + 1);
  }, [engine]);

  const value = useMemo<Ctx | null>(() => {
    if (!data) return null;
    const byDate = new Map(data.sessions.map((s) => [s.date, s]));
    const parsed = new Map<string, Overrides>();
    return {
      data,
      logs: buildLogIndex(data.sets),
      sessionOf: (d) => byDate.get(d),
      profile: profileOf(data.sessions),
      saveProfile: (p) => mutate(profileChange(byDate.get(PROFILE_DATE), p)),
      effortOf: (d, id) => {
        let o = parsed.get(d);
        if (!o) parsed.set(d, (o = parseOverrides(byDate.get(d)?.overrides)));
        return o.effort?.[id] ?? null;
      },
      sync,
      loadError,
      photoMode,
      blob: blob.kind,
      blobProblem: blob.problem,
      mutate,
      retry,
    };
  }, [data, sync, loadError, photoMode, blob, mutate, retry]);

  if (!value) {
    return (
      <div className="center-msg">
        <p>
          {loadError === "offline"
            ? t("Không có mạng", "No connection")
            : loadError === "load-failed"
              ? t("Không tải được dữ liệu", "Couldn't load your data")
              : loadError || t("Đang tải số liệu", "Loading your data")}
        </p>
        {loadError && (
          <button className="btn primary" type="button" onClick={() => setReload((n) => n + 1)}>
            {t("Thử lại", "Try again")}
          </button>
        )}
      </div>
    );
  }
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

/** localStorage có thể bị chặn trong artifact: khi đó giữ hàng đợi trong bộ nhớ. */
function safeStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    localStorage.getItem("x");
    return localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
}
