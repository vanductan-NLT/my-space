// Bản panel ghi số cho artifact: thêm ô "Claude gợi ý tạ" ngay trên ô nhập tạ, bấm một cái là điền.
"use client";

import { useState } from "react";
import { EXERCISES, type Exercise } from "@/data/exercises";
import { exerciseText, kgLabelText } from "@/data/exercisesEn";
import { repsOf, restOf } from "@/data/plan";
import { START_FROM } from "@/data/rotation";
import { logChanges } from "@/lib/actions";
import { prText, targetWhy } from "@/lib/coach/copy";
import { exerciseStats, prAt } from "@/lib/coach/metrics";
import type { Target } from "@/lib/coach/target";
import type { Effort } from "@/lib/overrides";
import { previousLog } from "@/lib/progression";
import { useData } from "./DataProvider";
import { Icon, Meter } from "sotap/components/Icon";
import { NumField } from "sotap/components/NumField";
import { useI18n } from "./Prefs";
import { useRest } from "sotap/components/RestTimer";
import { KindChip } from "sotap/components/today/KindChip";
import { SetStopwatch } from "sotap/components/today/SetStopwatch";
import { AiPick } from "./AiPick";
import { useDay } from "sotap/components/today/useDay";

type Props = {
  exercise: Exercise;
  date: string;
  week: number;
  target: Target;
  /** Gọi khi chọn cảm giác hoặc bấm "Tiếp" (xong bài này, sang bài kế). Không tự gọi khi nhập đủ số vì còn đang gõ dở. */
  onDone?: () => void;
};

const EFFORTS: [Effort, string, string][] = [
  [1, "Nhẹ", "Easy"],
  [2, "Vừa", "Solid"],
  [3, "Nặng", "Hard"],
];

/**
 * Ghi tạ và số rep từng hiệp, thiên về nhìn hơn đọc: ô từng hiệp hiện sẵn số cần đạt, đạt thì chuyển xanh,
 * mục tiêu là một chip có biểu tượng, kỷ lục là huy hiệu, cảm giác là ba biểu tượng. Lời giải thích nằm sau nút "i".
 */
export function ExerciseLogPanel({ exercise: ex, date, week, target, onDone }: Props) {
  const { t, lang, short, kg: kgFmt } = useI18n();
  const { logs, mutate, profile } = useData();
  const { overrides, editOverrides } = useDay(date);
  const { start: startRest } = useRest();
  const [why, setWhy] = useState(false);

  const cur = logs.get(date, ex.id);
  const last = previousLog(logs, ex.id, date);
  const range = repsOf(ex, week);
  const count = Math.max(target.reps.length, cur?.reps.length ?? 0);
  const kg = cur?.kg ?? 0;
  const reps = Array.from({ length: count }, (_, i) => cur?.reps[i] ?? 0);
  // Bấm giờ ghi vào hiệp trống đầu tiên; đủ hết rồi thì ghi đè hiệp cuối.
  const firstEmpty = reps.findIndex((r) => r === 0);
  const timedSet = firstEmpty < 0 ? count - 1 : firstEmpty;

  const allDone = reps.length > 0 && reps.every((r) => r > 0);
  const save = (nextKg: number, nextReps: number[]) => mutate(logChanges(date, ex.id, nextKg, nextReps));
  const rest = restOf(ex);
  const unit = ex.timed ? t("giây", "sec") : t("rep", "reps");

  const effort = overrides.effort?.[ex.id];
  const stats = cur ? exerciseStats(logs, ex) : [];
  const stat = stats.find((s) => s.date === date);
  const pr = stat ? prAt(ex, stats, date) : null;

  const seedFrom = START_FROM[ex.id]?.from;
  const whyText = targetWhy(
    target,
    { ex, range, maxKg: profile.maxKg, seedName: seedFrom ? exerciseText(EXERCISES[seedFrom], lang).name : undefined, kg: kgFmt },
    lang,
  );

  return (
    <div className="log">
      <div className={`tgt k-${target.kind}`}>
        <KindChip kind={target.kind} />
        {!ex.bodyweight && target.kg > 0 && (
          <span className="tgt-kg num">
            {kgFmt(target.kg)}
            <small> kg</small>
          </span>
        )}
        <button
          type="button"
          className="info"
          aria-expanded={why}
          aria-label={t("Vì sao mục tiêu này?", "Why this target?")}
          onClick={() => setWhy(!why)}
        >
          <Icon name="info" size={18} weight={why ? "fill" : "duotone"} />
        </button>
      </div>
      {why && <p className="tgt-why">{whyText}</p>}

      <AiPick ex={ex} date={date} target={target} kg={kg} onApply={(n) => save(n, reps)} />

      {!ex.bodyweight && (
        <div className="line">
          <NumField
            wide
            decimal
            label={kgLabelText(ex.kgLabel, lang)}
            value={kg}
            placeholder={target.kg ? kgFmt(target.kg) : last?.kg ? kgFmt(last.kg) : "0"}
            onChange={(n) => save(n, reps)}
          />
          {kg === 0 && target.kg > 0 && (
            <button type="button" className="btn small usekg" onClick={() => save(target.kg, reps)}>
              {t(`Dùng ${kgFmt(target.kg)} kg`, `Use ${kgFmt(target.kg)} kg`)}
            </button>
          )}
        </div>
      )}
      {ex.timed && (
        <SetStopwatch
          range={range}
          setNo={timedSet + 1}
          onSave={(sec) => {
            save(kg, reps.map((x, j) => (j === timedSet ? sec : x)));
            // Bấm "Dừng và lưu" cho biết hiệp đã xong, nên tự nghỉ nếu còn hiệp sau.
            if (timedSet < count - 1) startRest(rest);
          }}
        />
      )}
      <div className="sets" style={{ "--n": count } as React.CSSProperties}>
        {reps.map((r, i) => (
          <NumField
            key={i}
            label={ex.timed ? t(`Hiệp ${i + 1} (giây)`, `Set ${i + 1} (sec)`) : t(`Hiệp ${i + 1}`, `Set ${i + 1}`)}
            value={r}
            ok={r > 0}
            met={r > 0 && target.kind !== "first" && r >= (target.reps[i] ?? 0)}
            placeholder={String(target.reps[i] ?? range[1])}
            onChange={(n) => save(kg, reps.map((x, j) => (j === i ? Math.round(n) : x)))}
          />
        ))}
      </div>
      {last && (
        <p className="last num">
          {t("Lần trước", "Last")} · {short(last.date)}: {ex.bodyweight || !last.kg ? "" : `${kgFmt(last.kg)} kg · `}
          {last.reps.join(" / ")} {unit}
        </p>
      )}

      <div className="actions">
        <button className="btn small with-icon" type="button" onClick={() => startRest(rest)} title={t(`Nghỉ ${rest} giây`, `Rest ${rest} s`)}>
          <Icon name="timer" size={18} />
          {rest}s
        </button>
        {allDone && (
          <div className="effort" role="group" aria-label={t("Bài này thấy thế nào?", "How did this feel?")}>
            {EFFORTS.map(([n, vi, en]) => (
              <button
                key={n}
                type="button"
                aria-pressed={effort === n}
                aria-label={t(vi, en)}
                onClick={() => {
                  editOverrides((o) => {
                    const next = { ...(o.effort ?? {}) };
                    if (next[ex.id] === n) delete next[ex.id];
                    else next[ex.id] = n;
                    return { ...o, effort: next };
                  });
                  if (effort !== n) onDone?.();
                }}
              >
                <Meter level={n} />
                <small>{t(vi, en)}</small>
              </button>
            ))}
            <button type="button" className="nextbtn" aria-label={t("Bài kế tiếp", "Next exercise")} onClick={() => onDone?.()}>
              <Icon name="next" size={20} weight="bold" />
            </button>
          </div>
        )}
      </div>

      {pr && stat && (
        <p className="prbadge" title={prText(ex, pr, stat, lang, kgFmt)}>
          <Icon name="trophy" size={16} weight="fill" /> {t("Kỷ lục mới", "New record")}
        </p>
      )}

    </div>
  );
}

/** Ô ghi chú của một bài (ví dụ "vai phải hơi đau"), lưu cùng ngày tập. */
export function ExerciseNote({ exercise: ex, date }: { exercise: Exercise; date: string }) {
  const { t, lang } = useI18n();
  const { overrides, editOverrides } = useDay(date);
  const name = exerciseText(ex, lang).name;
  return (
    <input
      className="note"
      type="text"
      maxLength={120}
      autoFocus
      placeholder={t("Ví dụ: vai phải hơi đau", "e.g. right shoulder a bit sore")}
      aria-label={t(`Ghi chú cho bài ${name}`, `Note for ${name}`)}
      value={overrides.notes[ex.id] ?? ""}
      onChange={(e) => editOverrides((o) => ({ ...o, notes: { ...o.notes, [ex.id]: e.target.value } }))}
    />
  );
}
