import { useState, useEffect, useRef } from "react";
import { todayOverview, buildTodaySession, kanaCard, nextHiraganaGroup } from "../lib/session";
import { deckMeta, allDeckStats } from "../lib/srs";
import {
  loadProgress,
  getStreak,
  studiedToday,
  reviewsToday,
  totalReviews,
} from "../lib/progress";
import { loadSettings, saveSettings, suggestedExamDates, FONT_SCALES } from "../lib/userdata";
import { nextLesson, lessonsOverview } from "../lib/lessons";
import { useDataVersion } from "../lib/useDataVersion";
import StudyRunner from "./common/StudyRunner";
import "../styles/tabs/home.css";
// Ô cài đặt ở đây dùng .qh__chip của quiz.css. Tab này không render QuizHub nên
// phải tự import, nếu không mở thẳng trang chủ là các nút hiện ra không style.
import "../styles/common/quiz.css";

/** Trang chủ "Học hôm nay". */
export default function HomeTab({ onGoTo }) {
  const [session, setSession] = useState(null);
  const [settings, setSettings] = useState(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef(null);
  // Vẽ lại mỗi khi SRS / tiến độ đổi (kể cả từ tab trình duyệt khác).
  const version = useDataVersion();

  // Dữ liệu 6 bộ đề (~186KB) và bộ sinh câu hỏi của các deck còn lại nặng; nạp
  // SAU khi màn hình đầu đã vẽ để mở app nhanh. `extra` = thẻ tới hạn của ngữ
  // pháp / số đếm / nghe / từ bổ nghĩa.
  const [exam, setExam] = useState({ open: [], mistakes: [], extra: [] });
  useEffect(() => {
    if (session) return undefined; // đang học: khỏi tính lại sau mỗi thẻ
    let alive = true;
    Promise.all([import("../lib/examStore"), import("../lib/sessionExtra")]).then(([m, x]) => {
      if (!alive) return;
      setExam({ open: m.inProgressExams(), mistakes: m.mistakeEntries(), extra: x.extraDueCards() });
    });
    return () => {
      alive = false;
    };
  }, [version, session]);

  useEffect(() => {
    if (showSettings && !session) settingsRef.current?.scrollIntoView({ block: "start" });
  }, [showSettings, session]);

  const start = (opts) => {
    const queue = buildTodaySession({ ...opts, mistakes: exam.mistakes, extra: exam.extra });
    if (queue.length) setSession({
      items: queue,
      title: "🔥 Phiên học hôm nay",
      subtitle: "Trộn mọi phần đang tới hạn theo lịch ôn + thẻ mới",
      color: "#f97316",
    });
  };

  if (session) {
    return (
      <StudyRunner
        {...session}
        onExit={() => setSession(null)}
      />
    );
  }

  const openExams = exam.open;
  const mistakes = exam.mistakes;
  const overview = todayOverview({ mistakes: exam.mistakes, extra: exam.extra });
  const progress = loadProgress();
  const streak = getStreak(progress);
  const today = studiedToday(progress);
  const doneToday = reviewsToday(progress);
  const goal = settings.dailyGoal || 30;
  const goalPct = Math.min(100, Math.round((doneToday / goal) * 100));
  const deckStats = allDeckStats();
  const lesson = nextLesson();
  const lessonsInfo = lessonsOverview();
  const hiragana = nextHiraganaGroup();
  const hasProgress = totalReviews(progress) > 0 || openExams.length > 0 ||
    Object.values(deckStats).some((s) => s.seen > 0);
  const hasVocabProgress = lessonsInfo.started > 0 || lessonsInfo.done > 0;
  const resumeHiragana = hiragana && (!hasProgress || (hiragana.started && !hasVocabProgress));
  const openLesson = () => onGoTo("vocabulary", { lessonId: lesson.lesson.id });
  const openExam = (examId) => onGoTo("exercises", { examId });
  const hiraganaPreview = hiragana?.chars.map((c) => c.char).join(" · ");
  const startHiragana = () => setSession({
    items: hiragana.chars.map(kanaCard),
    title: "あ Học Hiragana",
    subtitle: hiraganaPreview,
    color: "#22d3ee",
  });
  const startToday = () => start({});
  const dueMistakes = mistakes.filter((m) => m.due).length;

  return (
    <div className="hm">
      {/* ── Khối chính: hôm nay học gì ── */}
      <div className="hm-hero">
        <div className="hm-hero__left">
          <h2 className="hm-hero__label">Phiên hôm nay</h2>
          <div className="hm-hero__big">
            {overview.total > 0 ? (
              <>
                {overview.total}
                <span> thẻ</span>
              </>
            ) : (
              <span>Đã xong</span>
            )}
          </div>
          <div className="hm-hero__meta">
            {overview.total > 0 ? (
              <>
                {overview.due > 0 && `${overview.due} thẻ cần ôn · `}
                {overview.new > 0 && `${overview.new} thẻ mới · `}
                ~{overview.minutes} phút
              </>
            ) : (
              <>Bạn có thể học tiếp bài bên dưới hoặc luyện đề.</>
            )}
          </div>

          <div className="hm-hero__actions">
            {resumeHiragana && (
              <button className="hm-start" onClick={startHiragana}>
                ▶ {hasProgress ? "Học tiếp · Hiragana" : "Học Hiragana · 5 chữ đầu"}
              </button>
            )}
            {overview.total > 0 && (
              <button className={`hm-start${resumeHiragana ? " hm-start--ghost" : ""}`} onClick={startToday}>
                {resumeHiragana ? "Mở phiên hôm nay" : "▶ Bắt đầu phiên hôm nay"}
              </button>
            )}
            {overview.total === 0 && !resumeHiragana && (
              <button className="hm-start hm-start--ghost" onClick={() => onGoTo("exercises")}>
                Luyện đề →
              </button>
            )}
          </div>

          {overview.total > 0 && (
            <details className="hm-options">
              <summary>Tùy chọn ôn tập</summary>
              <div className="hm-breakdown">
                {overview.due > 0 && overview.new > 0 && (
                  <button className="hm-chip" onClick={() => start({ includeNew: false })}>
                    Chỉ ôn thẻ tới hạn
                  </button>
                )}
                {Object.entries(overview.breakdown).map(([deck, { due, new: fresh }]) => {
                  if (!due && !(fresh && overview.new)) return null;
                  const meta = deckMeta(deck);
                  return (
                    <button
                      key={deck}
                      className="hm-chip"
                      style={{ "--c": meta.color }}
                      onClick={() => start({ decks: [deck] })}
                      title={`Chỉ học ${meta.label}`}
                    >
                      {meta.icon} {meta.label}
                    </button>
                  );
                })}
              </div>
            </details>
          )}
        </div>

        {/* Vòng tiến độ mục tiêu ngày */}
        <div className="hm-hero__right">
          <div className="hm-ring" style={{ "--pct": goalPct }}>
            <div className="hm-ring__inner">
              <div className="hm-ring__n">{doneToday}</div>
              <div className="hm-ring__of">/ {goal}</div>
            </div>
          </div>
          <div className="hm-goal">
            <div className={`hm-streak ${today ? "is-on" : ""}`}>
              {today ? "🔥" : "🌱"} {streak} ngày liên tiếp
            </div>
            <div className="hm-goal__meta">
              {goalPct >= 100
                ? "✅ Đã đạt mục tiêu hôm nay!"
                : `Còn ${Math.max(0, goal - doneToday)} lượt nữa là đạt mục tiêu`}
            </div>
            <button className="hm-goal__btn" onClick={() => setShowSettings((v) => !v)}>
              ⚙️ Mục tiêu &amp; nhắc học
            </button>
          </div>
        </div>
      </div>

      {showSettings && (
        <GoalSettings
          panelRef={settingsRef}
          settings={settings}
          plan={overview.plan}
          onChange={(patch) => setSettings(saveSettings(patch))}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* ── Học tiếp từ đâu ── */}
      <div className="hm-grid">
        {lesson && (
          <div className="hm-card">
            <div className="hm-card__icon">📚</div>
            <div className="hm-card__title">
              Bài {lesson.lesson.index} · {lesson.lesson.categoryLabel}
            </div>
            <div className="hm-card__sub">
              {lesson.prog.mastered}/{lesson.prog.total} từ đã thuộc
              {lesson.prog.learning > 0 && ` · ${lesson.prog.learning} đang học`}
            </div>
            <button className="hm-card__btn" onClick={openLesson}>
              {lesson.prog.started && !lesson.prog.done ? "Học tiếp →" : "Mở bài học →"}
            </button>
          </div>
        )}

        {dueMistakes > 0 && (
          <div className="hm-card hm-card--alert">
            <div className="hm-card__icon">📕</div>
            <div className="hm-card__title">
              {dueMistakes} câu sai cần ôn lại
            </div>
            <button className="hm-card__btn" onClick={() => onGoTo("exercises", { view: "mistakes" })}>
              Mở Sổ tay lỗi →
            </button>
          </div>
        )}

        {openExams.map((e) => (
          <div key={e.examId} className="hm-card">
            <div className="hm-card__icon">✏️</div>
            <div className="hm-card__title">Đề {e.examId} đang làm dở</div>
            <div className="hm-card__sub">
              Đã làm {e.answered}/{e.total} câu · {e.mode === "test" ? "chế độ thi thử" : "chế độ luyện tập"}
            </div>
            <button className="hm-card__btn" onClick={() => openExam(e.examId)}>
              Tiếp tục làm →
            </button>
          </div>
        ))}

        <div className="hm-card">
          <div className="hm-card__icon">🎧</div>
          <div className="hm-card__title">Luyện nghe</div>
          <div className="hm-card__sub">
            Nghe từ, nghe câu và chép chính tả
          </div>
          <button className="hm-card__btn" onClick={() => onGoTo("listening")}>
            Vào luyện nghe →
          </button>
        </div>
      </div>

      {overview.plan && (
        <ExamCountdown
          plan={overview.plan}
          auto={!!settings.autoNewPerDay}
          onOpenSettings={() => {
            if (showSettings) settingsRef.current?.scrollIntoView({ block: "start" });
            else setShowSettings(true);
          }}
        />
      )}
    </div>
  );
}

/* ── Đếm ngược ngày thi ──────────────────────────────────────────────────── */

/** "2027-07-04" → "04/07/2027" (cách viết ngày quen thuộc của người Việt). */
const viDate = (key) => key.split("-").reverse().join("/");

function ExamCountdown({ plan, auto, onOpenSettings }) {
  return (
    <div className="hm-exam">
      <div className="hm-exam__main">
        <div className="hm-exam__title">
          ⏳ Còn <strong>{plan.daysLeft}</strong> ngày tới kỳ thi
          {plan.unlearned > 0 && (
            <>
              {" "}· cần ~<strong>{plan.perDay}</strong> thẻ mới/ngày
            </>
          )}
        </div>
        <div className="hm-exam__sub">
          {plan.unlearned > 0 ? (
            <>
              Học hết {plan.unlearned} thẻ chưa học (từ vựng, kanji, kana) trong {plan.learnDays} ngày,
              {plan.buffer > 0 ? ` chừa ${plan.buffer} ngày cuối chỉ để ôn` : " không còn ngày dự phòng để ôn"}
              {" "}— thi ngày {viDate(plan.examDate)}.
            </>
          ) : (
            <>Đã mở hết thẻ mới — từ giờ tới ngày {viDate(plan.examDate)} chỉ cần ôn đều mỗi ngày.</>
          )}
          {plan.unlearned > 0 &&
            (auto
              ? plan.capped
                ? ` Đang tự điều chỉnh, nhưng mỗi ngày mở tối đa ${plan.quota} thẻ để không ngập thẻ ôn.`
                : " Phiên hôm nay đang tự dùng con số này."
              : " Bật “tự điều chỉnh” để phiên hôm nay tự dùng con số này.")}
        </div>
      </div>
      <button className="hm-goal__btn" onClick={onOpenSettings}>
        📅 Đổi ngày thi
      </button>
    </div>
  );
}

/* ── Cài đặt mục tiêu & nhắc học ─────────────────────────────────────────── */

function GoalSettings({ settings, plan, panelRef, onChange, onClose }) {
  const suggested = suggestedExamDates();
  const autoActive = settings.autoNewPerDay && !!plan;
  const [notifState, setNotifState] = useState(
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );

  const askNotif = async () => {
    if (typeof Notification === "undefined") return;
    const p = await Notification.requestPermission();
    setNotifState(p);
    if (p === "granted") onChange({ reminderOn: true });
  };

  return (
    <div className="hm-settings" ref={panelRef}>
      <div className="hm-settings__head">
        <span>⚙️ Mục tiêu &amp; nhắc học</span>
        <button className="hm-settings__close" onClick={onClose}>✕</button>
      </div>

      <div className="hm-settings__row">
        <label htmlFor="goal">Mục tiêu mỗi ngày (số lượt ôn)</label>
        <div className="hm-settings__chips">
          {[10, 20, 30, 50, 100].map((n) => (
            <button
              key={n}
              className={`qh__chip ${settings.dailyGoal === n ? "is-on" : ""}`}
              onClick={() => onChange({ dailyGoal: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="hm-settings__row">
        <label>Số thẻ mới mỗi ngày</label>
        <div className="hm-settings__chips">
          {[5, 10, 15, 20, 30].map((n) => (
            <button
              key={n}
              className={`qh__chip ${settings.newPerDay === n ? "is-on" : ""}`}
              onClick={() => onChange({ newPerDay: n })}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="hm-settings__hint">
          {autoActive
            ? "Đang tự điều chỉnh theo ngày thi — con số chọn ở đây chỉ dùng khi tắt tự điều chỉnh."
            : "Thêm nhiều thẻ mới hôm nay = nhiều thẻ phải ôn trong những ngày tới. 10–15 là nhịp bền."}
        </div>
      </div>

      <div className="hm-settings__row">
        <label htmlFor="hm-exam-date">Ngày thi</label>
        <div className="hm-settings__chips">
          <input
            id="hm-exam-date"
            type="date"
            className="hm-settings__time"
            value={settings.examDate || ""}
            onChange={(e) => onChange({ examDate: e.target.value })}
          />
          {suggested.map((d) => (
            <button
              key={d}
              className={`qh__chip ${settings.examDate === d ? "is-on" : ""}`}
              onClick={() => onChange({ examDate: d })}
              title="Chủ nhật đầu tiên của tháng 7 / tháng 12 — ngày thi JLPT thường lệ"
            >
              JLPT {viDate(d)}
            </button>
          ))}
          {settings.examDate && (
            <button className="qh__chip" onClick={() => onChange({ examDate: "" })}>
              Bỏ ngày thi
            </button>
          )}
        </div>
        <div className="hm-settings__hint">
          {settings.examDate && !plan
            ? "Ngày thi này đã qua (hoặc là hôm nay) — chọn kỳ thi tiếp theo để xem đếm ngược."
            : "Gợi ý là Chủ nhật đầu tiên của tháng 7 và tháng 12 (lịch JLPT thường lệ) — hãy đối chiếu lịch chính thức nơi bạn thi."}
        </div>
      </div>

      <div className="hm-settings__row">
        <label>Tự điều chỉnh số thẻ mới theo ngày thi</label>
        <div className="hm-settings__chips">
          <button
            className={`qh__chip ${settings.autoNewPerDay ? "is-on" : ""}`}
            onClick={() => onChange({ autoNewPerDay: true })}
          >
            Bật
          </button>
          <button
            className={`qh__chip ${!settings.autoNewPerDay ? "is-on" : ""}`}
            onClick={() => onChange({ autoNewPerDay: false })}
          >
            Tắt
          </button>
        </div>
        <div className="hm-settings__hint">
          {plan
            ? `Theo ngày thi: ~${plan.perDay} thẻ mới/ngày` +
              (plan.capped ? ` (vượt trần, mỗi ngày chỉ mở tối đa ${plan.quota}).` : ".")
            : "Cần đặt ngày thi (trong tương lai) thì mới tự tính được; chưa có thì dùng số thẻ mới chọn ở trên."}
        </div>
      </div>

      <div className="hm-settings__row">
        <label>Cỡ chữ tiếng Nhật</label>
        <div className="hm-settings__chips">
          {FONT_SCALES.map((f) => (
            <button
              key={f.v}
              className={`qh__chip ${Number(settings.fontScale || 1) === f.v ? "is-on" : ""}`}
              onClick={() => onChange({ fontScale: f.v })}
            >
              <span lang="ja" style={{ fontSize: `${f.v}em` }}>あ</span> {f.label}
            </button>
          ))}
        </div>
        <div className="hm-settings__hint">
          Phóng to chữ Nhật trên thẻ lật, câu hỏi, ô kanji và bảng kana — áp dụng cho toàn app.
        </div>
      </div>

      <div className="hm-settings__row">
        <label>Hiện furigana mặc định</label>
        <div className="hm-settings__chips">
          <button
            className={`qh__chip ${settings.showFurigana ? "is-on" : ""}`}
            onClick={() => onChange({ showFurigana: true })}
          >
            Bật
          </button>
          <button
            className={`qh__chip ${!settings.showFurigana ? "is-on" : ""}`}
            onClick={() => onChange({ showFurigana: false })}
          >
            Tắt
          </button>
        </div>
        <div className="hm-settings__hint">
          Chỉ hiện cách đọc có thật trong dữ liệu — không tự suy đoán, nên không bao giờ hiện sai.
        </div>
      </div>

      <div className="hm-settings__row">
        <label>Nhắc học hằng ngày</label>
        {notifState === "unsupported" ? (
          <div className="hm-settings__hint">Trình duyệt này không hỗ trợ thông báo.</div>
        ) : notifState !== "granted" ? (
          <button className="hm-goal__btn" onClick={askNotif}>
            🔔 Cho phép thông báo
          </button>
        ) : (
          <>
            <div className="hm-settings__chips">
              <button
                className={`qh__chip ${settings.reminderOn ? "is-on" : ""}`}
                onClick={() => onChange({ reminderOn: !settings.reminderOn })}
              >
                {settings.reminderOn ? "Đang bật" : "Đang tắt"}
              </button>
              <input
                type="time"
                className="hm-settings__time"
                value={settings.reminderTime}
                onChange={(e) => onChange({ reminderTime: e.target.value })}
              />
            </div>
            <div className="hm-settings__hint">
              Nhắc một lần mỗi ngày khi đã quá giờ hẹn mà bạn chưa học. Lưu ý thật: chỉ chạy khi app
              đang mở ở bất kỳ tab nào (app không có server đẩy thông báo) — nên cài app ra màn hình chính.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
