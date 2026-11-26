// Bản tab Tiến độ cho artifact: thêm thẻ "Huấn luyện viên Claude" ngay dưới tiêu đề.
"use client";

import { phaseOf, planOf } from "@/data/plan";
import { PLAN_WEEKS, START_DATE, TET_DATE, addDays, daysBetween, weekOf } from "@/lib/dates";
import { RUN_ID } from "@/lib/types";
import { useData } from "./DataProvider";
import { Icon } from "sotap/components/Icon";
import { useNav } from "sotap/components/nav";
import { PageHead } from "sotap/components/PageHead";
import { useI18n } from "./Prefs";
import { ProgressRing } from "sotap/components/ProgressRing";
import { MuscleVolume } from "sotap/components/progress/MuscleVolume";
import { StrengthSection } from "sotap/components/progress/StrengthSection";
import { WeeklyReport } from "sotap/components/progress/WeeklyReport";
import { WeightSection } from "sotap/components/progress/WeightSection";
import { WinsSection } from "sotap/components/progress/WinsSection";
import { AiCoachCard } from "./AiCoachCard";

/** Số buổi chính đã đến hạn từ ngày bắt đầu tới hôm nay (không tính nghỉ và chạy không bắt buộc). */
function plannedSoFar(today: string): number {
  const end = daysBetween(START_DATE, today);
  let n = 0;
  for (let i = 0; i <= Math.min(end, PLAN_WEEKS * 7 - 1); i++) {
    const ty = planOf(addDays(START_DATE, i)).type;
    if (!ty.rest && !ty.optional) n++;
  }
  return n;
}

export function ProgressTab() {
  const { t, kg } = useI18n();
  const { today } = useNav();
  const { data } = useData();

  const w = weekOf(today);
  const tetLeft = Math.max(0, daysBetween(today, TET_DATE));
  const sessions = data.sessions.filter((s) => s.done).length;
  const planned = plannedSoFar(today);
  let runMin = 0;
  let runKm = 0;
  for (const s of data.sets) {
    if (s.exerciseId === RUN_ID) {
      runMin += s.reps;
      runKm += s.kg;
    }
  }
  const ph = phaseOf(w);

  return (
    <>
      <PageHead
        eyebrow={t(`Còn ${tetLeft} ngày đến Tết`, `${tetLeft} days until Tet`)}
        title={t("Tiến độ", "Progress")}
        sub={w >= 1 ? t(ph.n, ph.nEn) : t("Chưa bắt đầu", "Not started")}
        right={<ProgressRing value={Math.max(0, Math.min(w, PLAN_WEEKS))} total={PLAN_WEEKS} label={t("tuần", "weeks")} size={68} />}
      />

      <AiCoachCard />

      <WeeklyReport />

      <div className="pgrid wide-left">
        <div className="col">
          <WeightSection />
          <MuscleVolume />
        </div>
        <div className="col">
          <WinsSection />
          <StrengthSection />
          <section className="card t-run">
            <h2 className="h-lg">{t("Đã làm được", "Done so far")}</h2>
            <div className="kpis" style={{ marginTop: 10 }}>
              <div className="kpi k-good">
                <span className="kpi-ic">
                  <Icon name="checkCircle" size={17} weight="fill" />
                </span>
                <b className="num">
                  {sessions}/{planned}
                </b>
                <span>{t("Buổi đã xong", "Sessions done")}</span>
              </div>
              <div className="kpi k-up">
                <span className="kpi-ic">
                  <Icon name="timer" size={17} weight="fill" />
                </span>
                <b className="num">{runMin}</b>
                <span>{t("Phút chạy, đi bộ", "Run, walk minutes")}</span>
              </div>
              <div className="kpi k-low">
                <span className="kpi-ic">
                  <Icon name="run" size={17} weight="fill" />
                </span>
                <b className="num">{kg(runKm)}</b>
                <span>{t("Km đã chạy", "Km covered")}</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
