import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { rateCard, getCard, getStatus } from "../../lib/srs";
import { recordReview } from "../../lib/progress";
import { matchesKana } from "../../lib/romaji";
import { shuffle } from "../../lib/random";
import { loadSettings } from "../../lib/userdata";
import { writeRaw } from "../../lib/storage";
import { cardKey, sessionKey, loadRun, saveRun, clearRun } from "../../lib/runstate";
import { speak, ttsSupported, hasJaVoice } from "../../lib/tts";
import SpeakButton from "./SpeakButton";
import WritePad from "./WritePad";
import NoteBox from "./NoteBox";
import Ruby from "./Ruby";
import "../../styles/common/runner.css";

/**
 * Bộ chạy phiên học DÙNG CHUNG cho mọi loại bài: flashcard, chọn đáp án, gõ đáp án.
 * Nhờ vậy Từ vựng, Kanji, Kana, Ngữ pháp, Số đếm, Nghe, Sổ tay lỗi và phiên
 * "Học hôm nay" đều đi qua một luồng duy nhất và cùng ghi vào SRS.
 *
 * Mỗi phần tử `items` có dạng:
 *   { deck, id, kind: "flash" | "choice" | "type", ... }  (xem lib/session.js & lib/quizgen.js)
 *
 * Thẻ lật: `speak` đọc được ở cả hai mặt, `speakBack` chỉ hiện sau khi lật —
 * dùng cho thẻ mà chính cách đọc là đáp án (số đếm, giờ, ngày…), nghe trước là lộ.
 *
 * `items` cần được memo hoá ở phía gọi để phiên không bị dựng lại mỗi lần render.
 */

const EMPTY_STATS = { ok: 0, no: 0, vague: 0 };
const FRESH = (items) => ({ queue: items, graded: [], stats: EMPTY_STATS, missed: [], resumed: 0 });

/**
 * Dựng phiên từ bản lưu (nếu có): bỏ những thẻ đã chấm ra khỏi hàng đợi và giữ
 * nguyên điểm. Lọc theo ID nên không phụ thuộc thứ tự — SRS có sắp lại thẻ giữa
 * hai lần vào vẫn nối tiếp đúng chỗ.
 */
function resumeSession(items, scope) {
  if (!items.length) return { key: null, ...FRESH(items) };
  const cardsKey = sessionKey(items);
  const key = scope ? `${scope}:${cardsKey}` : cardsKey;
  const saved = loadRun(key);
  if (!saved) return { key, ...FRESH(items) };

  const graded = new Set(saved.graded || []);
  const queue = items.filter((it) => !graded.has(cardKey(it)));
  // Chấm hết rồi mà vẫn còn bản lưu (thoát ngay ở màn tổng kết) → coi như phiên mới.
  if (!queue.length) return { key, ...FRESH(items) };

  const missed = new Set(saved.missed || []);
  return {
    key,
    queue,
    graded: saved.graded || [],
    stats: { ...EMPTY_STATS, ...(saved.stats || {}) },
    missed: items.filter((it) => missed.has(cardKey(it))),
    resumed: items.length - queue.length,
  };
}

// Mỗi mảng `items` mới = một phiên mới. Gắn khoá theo ĐỊNH DANH mảng để React
// dựng lại hẳn Runner (state + ref sạch), thay cho effect setState-hàng-loạt.
const sessionIds = new WeakMap();
let sessionSeq = 0;
const sessionIdOf = (items) => {
  if (!items || typeof items !== "object") return 0;
  if (!sessionIds.has(items)) sessionIds.set(items, ++sessionSeq);
  return sessionIds.get(items);
};

export default function StudyRunner(props) {
  return <Runner key={sessionIdOf(props.items)} {...props} />;
}

function Runner({
  items,
  title,
  subtitle,
  onExit,
  srs = true,
  color = "#a78bfa",
  sessionScope,
  persistSession = true,
}) {
  const settings = loadSettings();
  // Chạy trong lúc render (không phải effect) để phiên học dở hiện ra ngay từ lượt
  // vẽ đầu, không nháy qua thẻ số 1.
  // Phiên dựng từ lịch ôn mới nhất có thể cần hỏi lại chữ vừa chấm Quên.
  const session = useMemo(
    () => persistSession ? resumeSession(items, sessionScope) : { key: null, ...FRESH(items) },
    [items, sessionScope, persistSession],
  );
  const [queue, setQueue] = useState(session.queue);
  const [pos, setPos] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [firstFlash, setFirstFlash] = useState(null);
  const [selected, setSelected] = useState(null);
  const [typed, setTyped] = useState("");
  const [typeOk, setTypeOk] = useState(null);
  const [done, setDone] = useState(false);
  const [stats, setStats] = useState(session.stats);
  const [missed, setMissed] = useState(session.missed);
  const [resumed, setResumed] = useState(session.resumed);
  const [autoPlay, setAutoPlay] = useState(true);
  const [furigana, setFurigana] = useState(settings.showFurigana);
  const requeued = useRef(new Map());
  const graded = useRef(new Set(session.graded));
  const inputRef = useRef(null);

  const item = queue[pos];
  const audible = ttsSupported() && hasJaVoice();

  const revealFlash = () => {
    if (!firstFlash) setFirstFlash({ item, pos });
    setRevealed(true);
  };

  /** Ghi nhớ tiến độ — gọi sau mỗi lượt chấm, payload chỉ gồm id nên rất nhẹ. */
  const remember = useCallback(
    (nextStats, nextMissed) => {
      if (!session.key) return;
      saveRun(session.key, {
        graded: [...graded.current],
        missed: nextMissed.map(cardKey),
        stats: nextStats,
      });
    },
    [session.key],
  );

  // Câu nghe: tự phát khi sang thẻ mới.
  useEffect(() => {
    if (!item?.audio || !autoPlay || !audible) return;
    const t = setTimeout(() => speak(item.audio), 220);
    return () => clearTimeout(t);
  }, [item, autoPlay, audible]);

  // Câu gõ đáp án: tự focus ô nhập.
  useEffect(() => {
    if (item?.kind === "type" && !revealed) inputRef.current?.focus();
  }, [item, revealed]);

  const advance = useCallback(
    (wrongItem) => {
      // Mọi quyết định tính TRƯỚC khi gọi setState: React StrictMode gọi hàm
      // updater hai lần, nên không được đặt setState/side-effect bên trong updater.
      let requeue = false;
      if (wrongItem) {
        // Thẻ sai được đưa lại cuối hàng đợi (tối đa 2 lần) để gặp lại trong phiên.
        const key = `${wrongItem.deck}:${wrongItem.id}`;
        const n = requeued.current.get(key) || 0;
        if (n < 2) {
          requeued.current.set(key, n + 1);
          requeue = true;
        }
      }

      const nextLength = queue.length + (requeue ? 1 : 0);
      if (requeue) setQueue((q) => [...q, wrongItem]);
      if (pos + 1 >= nextLength) {
        setDone(true);
        if (session.key) clearRun(session.key); // hết phiên thì không còn gì để "học tiếp"
      } else setPos(pos + 1);

      setRevealed(false);
      setSelected(null);
      setTyped("");
      setTypeOk(null);
    },
    [queue, pos, session.key],
  );

  /** Chuyển thẻ thuần điều hướng — KHÔNG chấm, không ghi SRS. */
  const goTo = useCallback(
    (next) => {
      if (next < 0 || next >= queue.length) return;
      setPos(next);
      setRevealed(false);
      setSelected(null);
      setTyped("");
      setTypeOk(null);
    },
    [queue.length],
  );

  /**
   * Xáo trộn những thẻ CHƯA học tới (từ vị trí hiện tại trở đi). Thẻ đã đi qua
   * giữ nguyên chỗ nên số thứ tự "x/y" và điểm phiên không bị nhảy; SRS cũng
   * không bị ảnh hưởng vì đây chỉ là thứ tự trong một phiên.
   * Tính mảng mới TRƯỚC khi setState — updater phải thuần (StrictMode gọi 2 lần).
   */
  const shuffleRest = useCallback(() => {
    // Câu chọn/gõ đã hiện đáp án là đã chấm điểm: giữ nó đúng chỗ, chỉ xáo từ thẻ
    // SAU nó — nếu không nó bị đẩy ra sau và người học phải trả lời (bị chấm) lần nữa.
    const scored = revealed && item?.kind !== "flash";
    const from = scored ? pos + 1 : pos;
    if (queue.length - from < 2) return;
    setQueue([...queue.slice(0, from), ...shuffle(queue.slice(from))]);
    if (scored) return; // đang xem đáp án — để nguyên màn hình, bấm "Tiếp theo" như thường
    setRevealed(false);
    setSelected(null);
    setTyped("");
    setTypeOk(null);
  }, [queue, pos, revealed, item]);

  /**
   * Một lượt chấm: cộng điểm, ghi thẻ sai và lưu tiến độ phiên. Tính giá trị mới
   * TRƯỚC khi setState (StrictMode gọi updater hai lần) rồi mới ghi xuống lưu trữ.
   */
  const score = useCallback(
    (rating) => {
      const nextStats = {
        ok: stats.ok + (rating === "remember" ? 1 : 0),
        no: stats.no + (rating === "forget" ? 1 : 0),
        vague: stats.vague + (rating === "vague" ? 1 : 0),
      };
      const nextMissed =
        rating === "forget" && !missed.some((x) => x.id === item.id) ? [...missed, item] : missed;
      graded.current.add(cardKey(item));
      setStats(nextStats);
      if (nextMissed !== missed) setMissed(nextMissed);
      remember(nextStats, nextMissed);
    },
    [stats, missed, item, remember],
  );

  const commit = useCallback(
    (rating, { ok, autoAdvance = true } = {}) => {
      if (!item) return;
      if (srs && item.deck) rateCard(item.deck, item.id, rating);
      recordReview(1, typeof ok === "boolean" ? ok : rating !== "forget");
      score(rating);
      if (autoAdvance) advance(rating === "forget" ? item : null);
    },
    [item, srs, advance, score],
  );

  // ── Trả lời ────────────────────────────────────────────────────────────────

  const pickChoice = (choice) => {
    if (revealed || !item) return;
    setSelected(choice);
    setRevealed(true);
    const ok = choice === item.answer;
    if (srs && item.deck) rateCard(item.deck, item.id, ok ? "remember" : "forget");
    recordReview(1, ok);
    score(ok ? "remember" : "forget");
  };

  const checkTyped = () => {
    if (!item) return;
    if (revealed) {
      advance(typeOk === false ? item : null);
      return;
    }
    if (!typed.trim()) return;
    const ok = matchesKana(typed, item.answer, item.accept || []);
    setTypeOk(ok);
    setRevealed(true);
    if (srs && item.deck) rateCard(item.deck, item.id, ok ? "remember" : "forget");
    recordReview(1, ok);
    score(ok ? "remember" : "forget");
  };

  const nextAfterReveal = () => {
    if (!item) return;
    const wasWrong =
      item.kind === "choice" ? selected !== item.answer : item.kind === "type" ? typeOk === false : false;
    advance(wasWrong ? item : null);
  };

  const restart = (only, { shuffled = false } = {}) => {
    const base = only === "missed" && missed.length ? missed : items;
    setQueue(shuffled ? shuffle(base) : base);
    setPos(0);
    setRevealed(false);
    setFirstFlash(null);
    setSelected(null);
    setTyped("");
    setTypeOk(null);
    setDone(false);
    setStats(EMPTY_STATS);
    setMissed([]);
    setResumed(0);
    requeued.current = new Map();
    graded.current = new Set();
    if (session.key) clearRun(session.key);
  };

  // ── Phím tắt ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e) => {
      if (done || !item) return;
      const tag = e.target?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        onExit?.();
        return;
      }
      if (item.kind === "type") {
        // Enter trong ô nhập do chính ô đó xử lý (onKeyDown của TypeBody). Trước
        // đây cả hai cùng bắt một phím Enter → một câu bị chấm HAI lần (ghi SRS,
        // lượt ôn, điểm phiên đều nhân đôi). Ở đây chỉ lo Enter sau khi đã hiện
        // đáp án — lúc đó ô nhập bị khoá nên mất tiêu điểm.
        if (e.key === "Enter" && !typing && revealed && !e.isComposing) {
          e.preventDefault();
          checkTyped();
        }
        return;
      }
      if (typing) return;

      // S = xáo trộn phần còn lại (dùng được ở cả thẻ lật và câu chọn đáp án)
      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        shuffleRest();
        return;
      }

      if (item.kind === "flash") {
        // e.code phòng trường hợp layout/IME báo e.key khác " "
        if (e.key === " " || e.code === "Space" || e.key === "Enter") {
          if (tag === "BUTTON") return;
          e.preventDefault();
          if (revealed) setRevealed(false);
          else revealFlash();
        } else if (e.key === "ArrowRight") {
          // → : chưa lật thì hiện đáp án, đã lật thì sang thẻ sau (không chấm)
          e.preventDefault();
          if (revealed) goTo(pos + 1);
          else revealFlash();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          goTo(pos - 1);
        } else if (revealed && ["1", "2", "3"].includes(e.key)) {
          e.preventDefault();
          commit(e.key === "1" ? "forget" : e.key === "2" ? "vague" : "remember");
        }
        return;
      }

      if (item.kind === "choice") {
        if (!revealed) {
          const n = Number(e.key);
          if (n >= 1 && n <= (item.choices?.length || 0)) {
            e.preventDefault();
            pickChoice(item.choices[n - 1]);
          }
        } else if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
          e.preventDefault();
          nextAfterReveal();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ── Tổng kết ───────────────────────────────────────────────────────────────

  const answered = stats.ok + stats.no + stats.vague;
  const acc = stats.ok + stats.no ? Math.round((stats.ok / (stats.ok + stats.no)) * 100) : null;

  const missedByTag = useMemo(() => {
    const map = new Map();
    missed.forEach((m) => {
      const k = m.tag || "Khác";
      map.set(k, (map.get(k) || 0) + 1);
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [missed]);

  if (!items.length) {
    return (
      <div className="run-empty">
        <div className="run-empty__icon">🎉</div>
        <p className="run-empty__text">Không có thẻ nào cần học ở đây.</p>
        <button className="run-btn" onClick={onExit}>← Quay lại</button>
      </div>
    );
  }

  if (done) {
    return (
      <div className="run-summary" style={{ "--c": color }}>
        <div className="run-summary__emoji">
          {acc === 100 ? "🎉" : acc != null && acc >= 70 ? "👏" : "💪"}
        </div>
        <h3 className="run-summary__title">Hoàn thành phiên học!</h3>
        <p className="run-summary__sub">
          {answered} lượt trả lời{acc != null ? ` · độ chính xác ${acc}%` : ""}
        </p>

        <div className="run-summary__stats">
          <div className="run-stat" style={{ "--c": "#34d399" }}>
            <div className="run-stat__n">{stats.ok}</div>
            <div className="run-stat__l">✓ Đúng / Nhớ</div>
          </div>
          {stats.vague > 0 && (
            <div className="run-stat" style={{ "--c": "#facc15" }}>
              <div className="run-stat__n">{stats.vague}</div>
              <div className="run-stat__l">🤔 Mơ hồ</div>
            </div>
          )}
          <div className="run-stat" style={{ "--c": "#f87171" }}>
            <div className="run-stat__n">{stats.no}</div>
            <div className="run-stat__l">✗ Sai / Quên</div>
          </div>
        </div>

        {missedByTag.length > 0 && (
          <div className="run-weak">
            <div className="run-weak__title">📌 Điểm cần ôn thêm</div>
            <div className="run-weak__list">
              {missedByTag.map(([tag, n]) => (
                <span key={tag} className="run-weak__chip">
                  {tag} <strong>×{n}</strong>
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="run-summary__actions">
          {missed.length > 0 && (
            <button className="run-btn run-btn--primary" onClick={() => restart("missed")}>
              🎯 Ôn lại {missed.length} thẻ sai
            </button>
          )}
          <button className="run-btn" onClick={() => restart()}>🔁 Học lại từ đầu</button>
          <button
            className="run-btn"
            onClick={() => restart(null, { shuffled: true })}
            title="Học lại cả bộ với thứ tự ngẫu nhiên"
          >
            🔀 Xáo trộn & học lại
          </button>
          <button className="run-btn run-btn--ghost" onClick={onExit}>← Quay lại</button>
        </div>
      </div>
    );
  }

  if (!item) return null;

  const card = srs && item.deck ? getCard(item.deck, item.id) : null;
  const status = card ? getStatus(card) : null;
  const pct = Math.round((pos / queue.length) * 100);
  // Còn ít nhất 2 thẻ chưa tới thì xáo mới có ý nghĩa (xem shuffleRest).
  const canShuffle =
    queue.length - (revealed && item.kind !== "flash" ? pos + 1 : pos) > 1;

  return (
    <div className={`runner${item.writePrompt ? " runner--write" : ""}`} style={{ "--c": item.color || color }}>
      {/* Thanh trên */}
      <div className="run-top">
        <button className="run-exit" onClick={onExit} title="Thoát (Esc)">✕</button>
        <div className="run-top__mid">
          <div className="run-top__title">{title}</div>
          {(resumed > 0 || subtitle) && (
            <div className="run-top__sub">
              {resumed > 0 ? `↩ Học tiếp phiên trước · đã xong ${resumed} thẻ` : subtitle}
            </div>
          )}
        </div>
        <div className="run-top__right">
          <span className="run-count">{pos + 1}/{queue.length}</span>
        </div>
      </div>

      <div className="run-track">
        <div className="run-track__fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="run-toolbar">
        <span className="run-score">
          <span className="ok">✓ {stats.ok}</span>
          <span className="no">✗ {stats.no}</span>
        </span>
        <span className="run-toolbar__right">
          {status && (
            <span className={`run-badge run-badge--${status}`}>
              {status === "new" ? "🆕 Mới" : status === "mastered" ? "✅ Đã thuộc" : `📚 L${card.box}`}
            </span>
          )}
          {resumed > 0 && (
            <button
              className="run-mini"
              onClick={() => restart()}
              title={`Bỏ tiến độ đã lưu (${resumed} thẻ) và học lại cả bộ từ thẻ đầu`}
            >
              ↺ Học lại từ đầu
            </button>
          )}
          {canShuffle && (
            <button
              className="run-mini"
              onClick={shuffleRest}
              title="Xáo trộn thứ tự các thẻ còn lại (phím S) — điểm và tiến độ giữ nguyên"
            >
              🔀 Xáo trộn
            </button>
          )}
          {item.audio && audible && (
            <button
              className={`run-mini ${autoPlay ? "is-on" : ""}`}
              onClick={() => setAutoPlay((v) => !v)}
              title="Tự phát khi sang câu mới"
            >
              {autoPlay ? "🔁 Tự phát" : "⏸ Tự phát"}
            </button>
          )}
          {item.kind !== "flash" && (
            <button
              className={`run-mini ${furigana ? "is-on" : ""}`}
              onClick={() => setFurigana((v) => !v)}
              title="Hiện/ẩn furigana (chỉ hiện cách đọc có trong dữ liệu)"
            >
              ふ Furigana
            </button>
          )}
        </span>
      </div>

      {/* Nội dung */}
      {item.kind === "flash" && (
        <FlashBody
          item={item}
          revealed={revealed}
          onFlip={revealed ? () => setRevealed(false) : revealFlash}
          onRate={(rating) => commit(rating)}
          furigana={furigana}
        />
      )}

      {item.kind === "choice" && (
        <ChoiceBody
          item={item}
          revealed={revealed}
          selected={selected}
          onPick={pickChoice}
          furigana={furigana}
          audible={audible}
        />
      )}

      {item.kind === "type" && (
        <TypeBody
          item={item}
          revealed={revealed}
          typed={typed}
          setTyped={setTyped}
          typeOk={typeOk}
          onSubmit={checkTyped}
          inputRef={inputRef}
          furigana={furigana}
          audible={audible}
        />
      )}

      {/* Điều khiển */}
      {item.kind === "flash" && (
        <>
          {item.writePrompt && (
            <div className="run-write">
              <WritePad
                key={`${pos}:${item.id}`}
                color={color}
                size={160}
                hint={revealed
                  ? <>Chữ mẫu <strong lang="ja" className="run-write__sample">{item.back}</strong></>
                  : "Viết theo trí nhớ rồi hiện đáp án"}
              />
            </div>
          )}
          {revealed && (
            <div className="run-rate">
              {firstFlash?.item === item && firstFlash.pos === pos && (
                <p className="run-rate__hint">
                  Chọn <strong>Quên</strong>, <strong>Mơ hồ</strong> hoặc <strong>Nhớ</strong> để lưu
                  mức độ nhớ và sang thẻ tiếp theo.
                </p>
              )}
              <button className="run-rate__btn is-forget" onClick={() => commit("forget")}>
                😟 Quên <kbd>1</kbd>
              </button>
              <button className="run-rate__btn is-vague" onClick={() => commit("vague")}>
                🤔 Mơ hồ <kbd>2</kbd>
              </button>
              <button className="run-rate__btn is-remember" onClick={() => commit("remember")}>
                😎 Nhớ <kbd>3</kbd>
              </button>
            </div>
          )}

          {/* Lật & chuyển thẻ bằng nút — trên máy tính thì mũi tên ←/→ làm cùng việc */}
          <div className="run-nav">
            <button
              className="run-navbtn"
              onClick={() => goTo(pos - 1)}
              disabled={pos === 0}
              title="Thẻ trước (phím ←)"
            >
              ← Trước
            </button>
            {revealed ? (
              <button
                className="run-navbtn run-navbtn--skip"
                onClick={() => goTo(pos + 1)}
                disabled={pos + 1 >= queue.length}
                title="Sang thẻ sau, không lưu mức độ nhớ (phím →)"
              >
                Bỏ qua thẻ này
              </button>
            ) : (
              <button
                className="run-navbtn run-navbtn--reveal"
                onClick={revealFlash}
                title="Hiện đáp án (phím → hoặc Space)"
              >
                👁 Hiện đáp án
              </button>
            )}
          </div>

          {!revealed && (
            <div className="run-hint">
              <kbd>Space</kbd> lật thẻ · <kbd>←</kbd>/<kbd>→</kbd> chuyển thẻ ·{" "}
              <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd> chấm nhớ · <kbd>S</kbd> xáo trộn ·{" "}
              <kbd>Esc</kbd> thoát
            </div>
          )}
        </>
      )}

      {item.kind === "choice" && revealed && (
        <button className="run-next" onClick={nextAfterReveal}>
          Tiếp theo → <kbd>Enter</kbd>
        </button>
      )}

      {item.kind === "type" && (
        <button className="run-next" onClick={checkTyped}>
          {revealed ? "Tiếp theo →" : "Kiểm tra"} <kbd>Enter</kbd>
        </button>
      )}

      {item.noteKind && revealed && (
        <div className="run-note">
          <NoteBox kind={item.noteKind} id={item.id} />
        </div>
      )}
    </div>
  );
}

// ── Thẻ lật ──────────────────────────────────────────────────────────────────

// Vuốt để chấm (chỉ cảm ứng / bút, chỉ SAU khi lật): ← Quên · → Nhớ · ↑ Mơ hồ.
// Ôn trên điện thoại thường chỉ rảnh một tay — với ngón cái, vuốt dễ hơn nhắm
// trúng ba nút nhỏ phía dưới. Chuột và bàn phím giữ nguyên như cũ.
const SWIPE_PX = 60;
const SWIPE_HINT_KEY = "swipe_hint_seen_v1";
const SWIPE_LABEL = { forget: "😟 Quên", vague: "🤔 Mơ hồ", remember: "😎 Nhớ" };

/** Hướng vuốt → mức chấm; chưa đủ ngưỡng hoặc vuốt xuống thì null (thẻ bật về). */
function swipeRating(dx, dy) {
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx <= -SWIPE_PX) return "forget";
    if (dx >= SWIPE_PX) return "remember";
  } else if (dy <= -SWIPE_PX) return "vague";
  return null;
}

function readHintSeen() {
  try {
    return localStorage.getItem(SWIPE_HINT_KEY) === "1";
  } catch {
    return true; // không đọc được bộ nhớ thì thôi khỏi gợi ý, đừng hiện mãi
  }
}

function FlashBody({ item, revealed, onFlip, onRate, furigana }) {
  const [drag, setDrag] = useState(null); // { id, x0, y0, dx, dy } khi đang vuốt
  const [hintSeen, setHintSeen] = useState(readHintSeen);
  // Vừa kéo thì trình duyệt vẫn bắn "click" lúc nhả tay — cờ này chặn lật thẻ nhầm.
  // Chỉ ghi trong handler sự kiện, không ghi trong lúc render.
  const dragged = useRef(false);
  const touchDevice = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches,
    [],
  );
  const canSwipe = revealed && !!onRate;

  const seeHint = () => {
    setHintSeen(true);
    writeRaw(SWIPE_HINT_KEY, "1");
  };

  const onPointerDown = (e) => {
    // Xoá cờ ở MỌI lần chạm, trước mọi điều kiện: vuốt xong trình duyệt thường
    // không bắn "click", nên cờ của lần vuốt trước sẽ nuốt mất cú chạm lật thẻ sau.
    dragged.current = false;
    if (!canSwipe || e.pointerType === "mouse") return;
    // Bấm nút đọc / link bên trong thẻ: để nút tự xử lý. Bắt pointer vào thẻ ở
    // đây sẽ cướp mất "click" của nút.
    if (e.target.closest?.("button, a, input, textarea")) return;
    try {
      // Giữ sự kiện về thẻ cả khi ngón tay trượt ra ngoài mép thẻ.
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer không còn hoạt động — vẫn vuốt được, chỉ là không bắt ngoài thẻ */
    }
    setDrag({ id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };

  const onPointerMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (Math.hypot(dx, dy) > 8) dragged.current = true;
    setDrag({ ...drag, dx, dy });
  };

  const onPointerUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const rating = swipeRating(drag.dx, drag.dy);
    setDrag(null);
    if (rating) {
      if (!hintSeen) seeHint();
      onRate(rating);
    }
  };

  const onClick = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    onFlip();
  };

  const preview = drag ? swipeRating(drag.dx, drag.dy) : null;
  const style = drag
    ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx / 20}deg)`, transition: "none" }
    : undefined;

  return (
    <>
      {canSwipe && touchDevice && !hintSeen && (
        <div className="run-swipehint">
          <span>👆 Vuốt thẻ để chấm: ← Quên · ↑ Mơ hồ · → Nhớ</span>
          <button className="run-swipehint__x" onClick={seeHint} aria-label="Ẩn gợi ý">
            ✕
          </button>
        </div>
      )}
      <div
        className={`run-card ${revealed ? "is-revealed" : ""} ${canSwipe ? "is-swipeable" : ""}`}
        style={style}
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        {preview && <div className={`run-swipe run-swipe--${preview}`}>{SWIPE_LABEL[preview]}</div>}
        <FlashFaces item={item} revealed={revealed} furigana={furigana} />
      </div>
    </>
  );
}

function FlashFaces({ item, revealed, furigana }) {
  return (
    <>
      {!revealed ? (
        <div className="run-card__face">
          <div className="run-card__label">{item.tag || "Thẻ"}</div>
          <div className="run-card__front">{item.front}</div>
          {item.frontSub && <div className="run-card__frontsub">{item.frontSub}</div>}
          {item.speak && <SpeakButton text={item.speak} size="lg" />}
          <div className="run-card__tap">Nhấn để xem đáp án</div>
        </div>
      ) : (
        <div className="run-card__face">
          <div className="run-card__label">Đáp án</div>
          <div className="run-card__frontsmall">
            {item.front}
            {(item.speakBack || item.speak) && (
              <SpeakButton text={item.speakBack || item.speak} />
            )}
          </div>
          <div className="run-card__back" lang={item.writePrompt ? "ja" : undefined}>{item.back}</div>
          {item.backSub && <div className="run-card__backsub">{item.backSub}</div>}
          {item.mnemonic && <div className="run-card__mnemonic">💡 {item.mnemonic}</div>}
          {item.example && (
            <div className="run-card__example">
              <div className="run-card__example-jp">
                <Ruby text={item.example.jp} on={furigana} />
                <SpeakButton text={item.example.jp} />
              </div>
              {item.example.romaji && (
                <div className="run-card__example-rm">{item.example.romaji}</div>
              )}
              <div className="run-card__example-vn">→ {item.example.vn}</div>
            </div>
          )}
          {item.extra?.length > 0 && (
            <div className="run-card__extra">
              {item.extra.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ── Chọn đáp án ──────────────────────────────────────────────────────────────

function ChoiceBody({ item, revealed, selected, onPick, furigana, audible }) {
  const isCorrect = selected === item.answer;
  const cls = (choice) => {
    if (!revealed) return "run-choice";
    if (choice === item.answer) return "run-choice is-correct";
    if (choice === selected) return "run-choice is-wrong";
    return "run-choice is-dim";
  };

  return (
    <div className="run-q">
      {item.prompt && <div className="run-q__prompt">{item.prompt}</div>}

      {item.audio ? (
        <AudioPrompt item={item} revealed={revealed} audible={audible} furigana={furigana} />
      ) : (
        <>
          <div className="run-q__text">
            {/* Câu hỏi cách đọc: furigana chính là đáp án nên chỉ hiện sau khi chọn. */}
            <Ruby text={item.question} on={furigana && (revealed || !item.asksReading)} />
            {item.speak && <SpeakButton text={item.speak} />}
          </div>
          {item.sub && <div className="run-q__sub">{item.sub}</div>}
        </>
      )}

      <div className="run-choices">
        {(item.choices || []).map((choice, i) => (
          <button
            key={i}
            className={cls(choice)}
            onClick={() => onPick(choice)}
            disabled={revealed}
          >
            <span className="run-choice__k">{i + 1}</span>
            <span className="run-choice__t">{choice}</span>
          </button>
        ))}
      </div>

      {revealed && (
        <div className={`run-reveal ${isCorrect ? "is-ok" : "is-no"}`}>
          <div className="run-reveal__head">
            {isCorrect ? "✅ Chính xác!" : `❌ Đáp án đúng: ${item.answer}`}
          </div>
          {item.reveal && (
            <div className="run-reveal__jp">
              <Ruby text={item.reveal} on={furigana} />
              <SpeakButton text={item.audio || item.speakBack || item.reveal} />
            </div>
          )}
          {item.explanation && <div className="run-reveal__ex">{item.explanation}</div>}
          {item.translation && <div className="run-reveal__vn">📝 {item.translation}</div>}
          {/* Cặp âm dễ nhầm: nghe lại từng từ liền nhau mới phân biệt được độ dài âm. */}
          {item.compare?.length > 0 && (
            <div className="run-compare">
              <div className="run-compare__label">🔁 Nghe lại để so sánh</div>
              {item.compare.map((c) => (
                <div
                  key={c.text}
                  className={`run-compare__row ${c.text === item.answer ? "is-answer" : ""}`}
                >
                  {audible && <SpeakButton text={c.speak || c.text} />}
                  <span className="run-compare__jp">{c.text}</span>
                  {c.sub && <span className="run-compare__sub">{c.sub}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Gõ đáp án ────────────────────────────────────────────────────────────────

function TypeBody({ item, revealed, typed, setTyped, typeOk, onSubmit, inputRef, furigana, audible }) {
  return (
    <div className="run-q">
      {item.prompt && <div className="run-q__prompt">{item.prompt}</div>}

      {item.audio ? (
        <AudioPrompt item={item} revealed={revealed} audible={audible} furigana={furigana} />
      ) : (
        <>
          <div className="run-q__text">
            <Ruby text={item.question} on={furigana} />
          </div>
          {item.sub && <div className="run-q__sub">{item.sub}</div>}
        </>
      )}

      <input
        ref={inputRef}
        className={`run-input ${revealed ? (typeOk ? "is-ok" : "is-no") : ""}`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          // Enter để chốt chữ trong bộ gõ tiếng Nhật (IME) không phải là nộp bài.
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder="Gõ kana hoặc romaji rồi Enter…"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        disabled={revealed}
      />

      {revealed && (
        <div className={`run-reveal ${typeOk ? "is-ok" : "is-no"}`}>
          <div className="run-reveal__head">
            {typeOk ? "✅ Chính xác!" : `❌ Đáp án: ${item.answer}`}
          </div>
          {item.accept?.length > 0 && !typeOk && (
            <div className="run-reveal__ex">Cũng được tính đúng: {item.accept.join(" · ")}</div>
          )}
          {item.explanation && <div className="run-reveal__ex">{item.explanation}</div>}
          {item.translation && <div className="run-reveal__vn">📝 {item.translation}</div>}
        </div>
      )}
    </div>
  );
}

// ── Câu hỏi dạng nghe ────────────────────────────────────────────────────────

function AudioPrompt({ item, revealed, audible, furigana }) {
  if (!audible) {
    return (
      <div className="run-audio run-audio--off">
        ⚠️ Máy này không có giọng đọc tiếng Nhật nên không phát được câu nghe.
        <div className="run-audio__fallback">{item.audio}</div>
      </div>
    );
  }
  return (
    <div className="run-audio">
      <SpeakButton text={item.audio} size="xl" label="Phát lại" />
      <div className="run-audio__hint">
        {revealed ? (
          <span className="run-audio__script">
            <Ruby text={item.reveal || item.audio} on={furigana} />
          </span>
        ) : (
          "Nghe rồi chọn đáp án — bấm loa để nghe lại"
        )}
      </div>
    </div>
  );
}
