// Bản AppShell của Sổ tập Tân cho artifact: không đăng nhập/đăng xuất, ngôn ngữ và giao diện theo My Space.
"use client";

import { parseOverrides } from "@/lib/overrides";
import { elapsedSeconds, isRunning, longClock } from "@/lib/workout";
import { DataProvider, useData } from "./DataProvider";
import { AppMark, Icon, type IconName } from "sotap/components/Icon";
import { NavProvider, TABS, useNav, type TabId } from "sotap/components/nav";
import { useI18n } from "./Prefs";
import { RestProvider } from "sotap/components/RestTimer";
import { useNowEverySecond } from "sotap/components/today/WorkoutCard";
import { LibraryTab } from "sotap/components/tabs/LibraryTab";
import { PhotosTab } from "./PhotosTab";
import { ProgressTab } from "sotap/components/tabs/ProgressTab";
import { TodayTab } from "sotap/components/tabs/TodayTab";
import { WeekTab } from "sotap/components/tabs/WeekTab";
import { ToastProvider } from "sotap/components/Toast";

// Khung app. Máy tính (từ 900 px): thanh bên trái có logo, năm mục có biểu tượng màu, đồng hồ buổi tập,
// trạng thái lưu, ngôn ngữ, giao diện và đăng xuất. Điện thoại: đầu trang mỏng và thanh tab dưới đáy
// (ngón cái với tới khi cầm một tay); ngôn ngữ, giao diện, đăng xuất nằm trong menu "…".
// Cả hai bản cùng nằm trong trang, CSS ẩn bản không dùng nên đổi cỡ cửa sổ không phải vẽ lại.

const VIEWS: Record<TabId, () => React.JSX.Element> = {
  "hom-nay": TodayTab,
  "lich-tuan": WeekTab,
  "tien-do": ProgressTab,
  anh: PhotosTab,
  "bai-tap": LibraryTab,
};

/** Trạng thái lưu: biểu tượng đám mây (đã lưu, đang lưu, lỗi). Lỗi thì bấm để thử lại. */
function SyncIndicator({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { sync, loadError, retry } = useData();
  let state = "ok";
  let icon: IconName = "saved";
  let text = t("Đã đồng bộ", "Synced");
  if (sync.save === "saving") {
    state = "saving";
    icon = "saving";
    text = t("Đang lưu", "Saving");
  } else if (sync.save === "saved") {
    text = t("Đã lưu", "Saved");
  } else if (sync.save === "error") {
    state = "err";
    icon = "syncError";
    text = t("Lỗi lưu, bấm thử lại", "Save failed, tap to retry");
  } else if (loadError) {
    state = "err";
    icon = loadError === "offline" ? "offline" : "syncError";
    text = t("Chưa cập nhật, bấm thử lại", "Not updated, tap to retry");
  }
  const isErr = state === "err";
  return (
    <button
      type="button"
      className={`sync ${state}${compact ? " compact" : ""}`}
      onClick={isErr ? retry : undefined}
      title={(sync.error || (loadError === "offline" || loadError === "load-failed" ? "" : loadError)) || text}
      aria-label={text}
      aria-live="polite"
    >
      <Icon name={icon} size={compact ? 20 : 18} />
      {(!compact || isErr) && <span>{compact ? t("Lỗi lưu", "Not saved") : text}</span>}
    </button>
  );
}

/** Chip khi hôm nay đang bấm giờ buổi tập: thấy thời gian ở mọi tab, bấm để về tab Hôm nay. */
function WorkoutChip() {
  const { t } = useI18n();
  const { today, setTab } = useNav();
  const { sessionOf } = useData();
  const w = parseOverrides(sessionOf(today)?.overrides).workout;
  const running = isRunning(w);
  const now = useNowEverySecond(running);
  if (!running) return null;
  return (
    <button type="button" className="wchip" onClick={() => setTab("hom-nay")} aria-label={t("Đang tập, về tab Hôm nay", "Training now, go to Today")}>
      <i />
      {longClock(elapsedSeconds(w, now))}
    </button>
  );
}

function Brand() {
  const { t } = useI18n();
  return (
    <div className="brand">
      <AppMark size={34} />
      <span>
        <b>{t("Sổ tập Tân", "Tan's Log")}</b>
        <small>{t("16 tuần đến Tết", "16 weeks to Tet")}</small>
      </span>
    </div>
  );
}

/** Thanh bên trái trên máy tính. */
function SideNav() {
  const { t } = useI18n();
  const { tab, setTab } = useNav();
  return (
    <aside className="side">
      <Brand />
      <nav className="side-nav" aria-label={t("Các mục", "Sections")}>
        {TABS.map(([id, vi, en, icon, tone]) => (
          <button key={id} type="button" aria-current={id === tab ? "page" : undefined} onClick={() => setTab(id)}>
            <Icon name={icon} size={20} className={tone} weight={id === tab ? "fill" : "duotone"} />
            {t(vi, en)}
          </button>
        ))}
      </nav>
      <div className="side-foot">
        <WorkoutChip />
        <SyncIndicator />
      </div>
    </aside>
  );
}

/** Đầu trang mỏng trên điện thoại. Ngôn ngữ và giao diện theo Cài đặt của My Space. */
function TopBar() {
  const { t } = useI18n();
  return (
    <header className="topbar">
      <Brand />
      <WorkoutChip />
      <SyncIndicator compact />
    </header>
  );
}

/** Thanh tab dưới đáy trên điện thoại. */
function TabBar() {
  const { t } = useI18n();
  const { tab, setTab } = useNav();
  return (
    <nav className="tabbar" aria-label={t("Các mục", "Sections")}>
      {TABS.map(([id, vi, en, icon, tone]) => (
        <button key={id} type="button" aria-current={id === tab ? "page" : undefined} onClick={() => setTab(id)}>
          <Icon name={icon} size={24} className={id === tab ? tone : undefined} weight={id === tab ? "fill" : "duotone"} />
          <span>{t(vi, en)}</span>
        </button>
      ))}
    </nav>
  );
}

function Shell() {
  const { tab } = useNav();
  const View = VIEWS[tab];
  return (
    <div className="app">
      <SideNav />
      <div className="appmain">
        <TopBar />
        <main className={`view-${tab}`}>
          <View />
        </main>
      </div>
      <TabBar />
    </div>
  );
}

export function AppShell() {
  return (
    <ToastProvider>
      <DataProvider>
        <NavProvider>
          <RestProvider>
            <Shell />
          </RestProvider>
        </NavProvider>
      </DataProvider>
    </ToastProvider>
  );
}
