"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useI18n as useMySpaceI18n } from "myspace/lib/i18n";
import { fmtFull, fmtShort } from "@/lib/dates";
import { DAY_NAMES, LANGS, kgText, pick, type Lang } from "@/lib/i18n";
import { Icon, type IconName } from "sotap/components/Icon";

// Tuỳ chọn của người dùng: ngôn ngữ (Việt/Anh) và giao diện (tự động/sáng/tối).
// Lưu trong localStorage, không cần đăng nhập hay Sheet. Mọi component đọc qua useSyncExternalStore
// nên đổi một chỗ là cả app đổi ngay. Script nhỏ trong layout đặt sẵn giao diện trước khi vẽ để không bị nháy.

const LANG_KEY = "sotap-lang";
const THEME_KEY = "sotap-theme";

export type Theme = "system" | "light" | "dark";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  window.addEventListener("storage", cb); // đổi ở tab khác
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v && (allowed as readonly string[]).includes(v)) return v as T;
  } catch {
    /* localStorage bị chặn: dùng mặc định */
  }
  return fallback;
}

const readLang = (): Lang => read<Lang>(LANG_KEY, LANGS, "vi");
const readTheme = (): Theme => read<Theme>(THEME_KEY, ["system", "light", "dark"], "system");

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* vẫn áp dụng cho phiên hiện tại */
  }
}

export function setLang(lang: Lang) {
  save(LANG_KEY, lang);
  document.documentElement.lang = lang;
  emit();
}

export function setTheme(theme: Theme) {
  save(THEME_KEY, theme);
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  emit();
}

// Bản artifact: ngôn ngữ theo My Space (Cài đặt của My Space), giao diện theo data-theme của My Space.
export const useLang = (): Lang => useMySpaceI18n().lang as Lang;
void readLang;
export const useTheme = (): Theme => useSyncExternalStore(subscribe, readTheme, () => "system");

/** Hàm dịch và định dạng theo ngôn ngữ đang chọn. t("tiếng Việt", "English"). */
export function useI18n() {
  const lang = useLang();
  return useMemo(
    () => ({
      lang,
      t: <T,>(vi: T, en: T): T => pick(lang, vi, en),
      /** Tên thứ từ chỉ số 0 (Chủ nhật) đến 6. */
      day: (dow: number) => DAY_NAMES[lang][dow],
      short: (date: string) => fmtShort(date, lang),
      full: (date: string) => fmtFull(date, lang),
      kg: (n: number) => kgText(n, lang),
    }),
    [lang],
  );
}

export const THEMES: [Theme, IconName, string, string][] = [
  ["system", "auto", "Tự động", "Auto"],
  ["light", "sun", "Sáng", "Light"],
  ["dark", "moon", "Tối", "Dark"],
];

/** Ngôn ngữ (VI | EN) và giao diện (tự động, sáng, tối): hai nhóm nút, thấy ngay đang chọn gì, không phải bấm vòng. */
export function PrefsBar() {
  return null;
}
