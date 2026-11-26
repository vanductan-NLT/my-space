// Bản tab Hôm nay cho artifact: thêm thẻ "Claude gợi ý mức tạ" ở ngày tập tạ.
"use client";

import { planOf } from "@/data/plan";
import { addDays, daysBetween, dow } from "@/lib/dates";
import { Icon } from "sotap/components/Icon";
import { useNav } from "sotap/components/nav";
import { useI18n } from "./Prefs";
import { RestDay } from "sotap/components/today/RestDay";
import { RunDay } from "sotap/components/today/RunDay";
import { StrengthDay } from "sotap/components/today/StrengthDay";
import { AiDayCard } from "./AiDayCard";

/** Thanh chuyển ngày: lùi, tới một ngày, và nút về hôm nay khi đang xem ngày khác. */
function DayNav() {
  const { t, day, short } = useI18n();
  const { viewDate, today, openDay, backToToday } = useNav();
  const gap = daysBetween(today, viewDate);
  const name =
    gap === 0 ? t("Hôm nay", "Today") : gap === 1 ? t("Ngày mai", "Tomorrow") : gap === -1 ? t("Hôm qua", "Yesterday") : `${day(dow(viewDate))} ${short(viewDate)}`;
  return (
    <div className="daynav">
      <button type="button" className="iconbtn" aria-label={t("Ngày trước", "Previous day")} onClick={() => openDay(addDays(viewDate, -1))}>
        <Icon name="left" size={18} weight="bold" />
      </button>
      <span className="daynav-name">{name}</span>
      <button type="button" className="iconbtn" aria-label={t("Ngày sau", "Next day")} onClick={() => openDay(addDays(viewDate, 1))}>
        <Icon name="right" size={18} weight="bold" />
      </button>
      {gap !== 0 && (
        <button type="button" className="pill" onClick={backToToday}>
          <Icon name="undo" size={15} weight="bold" />
          {t("Về hôm nay", "Back to today")}
        </button>
      )}
    </div>
  );
}

/** Tab Hôm nay: thanh chuyển ngày và đúng loại buổi theo lịch của ngày đang xem. */
export function TodayTab() {
  const { viewDate } = useNav();
  const T = planOf(viewDate).type;

  return (
    <>
      <DayNav />
      {!T.rest && !T.run && <AiDayCard date={viewDate} />}
      {T.rest ? (
        <RestDay key={viewDate} date={viewDate} />
      ) : T.run ? (
        <RunDay key={viewDate} date={viewDate} />
      ) : (
        <StrengthDay key={viewDate} date={viewDate} />
      )}
    </>
  );
}
