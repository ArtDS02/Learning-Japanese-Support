import { useState, useMemo, useRef, useEffect } from "react";
import kanjiData from "../data/kanji.json";
import { getCard, getStatus, getStats, needsReview, orderForStudy, rateCard, MASTERED_BOX } from "../lib/srs";
import { kanjiCard, kanjiRecallCard, newQuotaLeft } from "../lib/session";
import { vocabWithKanji } from "../lib/searchIndex";
import { similarKanji } from "../lib/kanjiSimilar";
import { kanjiWords, wordLevels, wordsWithKanji } from "../lib/kanjiWords";
import { openKanjiPracticeSheet } from "../lib/kanjiSheet";
import { exportKanjiPdf } from "../lib/kanjiPdf";
import { loadStrokes, strokesReady, withStrokes, useKanjiStrokes } from "../lib/kanjiStrokes";
import KanjiWords from "./KanjiWords";
import KanjiLookalikes from "./KanjiLookalikes";
import { groupsWithKanji, lookalikeGroups } from "../lib/kanjiLookalikes";
import StudyRunner from "./common/StudyRunner";
import QuizHub from "./common/QuizHub";
import SpeakButton from "./common/SpeakButton";
import NoteBox from "./common/NoteBox";
import WritePad from "./common/WritePad";
import Modal from "./common/Modal";
import FilterRow from "./common/FilterRow";
import { useDataVersion } from "../lib/useDataVersion";
import { dayKey, readJSON, writeJSON } from "../lib/storage";
import "../styles/tabs/kanji.css";
import "../styles/tabs/kanji-extra.css";

const MARKED_KEY = "kanji_marked";
const SHORT_SESSION_SIZE = 5;
const kanjiId = (kanji) => kanji.id;

/**
 * "Đã học" nay được SUY RA từ SRS (box >= MASTERED_BOX) thay vì là một set đánh
 * dấu tay riêng — trước đây hai nguồn này có thể mâu thuẫn nhau. Set cũ
 * `kanji_learned` đã được chuyển vào SRS lúc khởi động (xem lib/migrate.js).
 */
const LEVELS = kanjiData.meta?.levels || ["N5", "N4"];
const LEVEL_COLOR = { N5: "#34d399", N4: "#38bdf8" };

export default function KanjiTab({ initialSearch }) {
  const [activeCategory, setActiveCategory] = useState("all");
  const [activeLevel, setActiveLevel] = useState("all");
  const [radicalFilter, setRadicalFilter] = useState("all"); // lọc phụ theo bộ thủ
  const [search, setSearch] = useState(initialSearch || "");
  const [selectedIdx, setSelectedIdx] = useState(null);
  const [marked, setMarked] = useState(() => {
    try {
      const saved = localStorage.getItem(MARKED_KEY);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [study, setStudy] = useState(null);
  const [view, setView] = useState("chars"); // chars | words | look
  const [showQuiz, setShowQuiz] = useState(false);
  const [printMode, setPrintMode] = useState(false); // chọn kanji để xuất tập viết
  const [printSel, setPrintSel] = useState(() => new Set());
  const [pdfBusy, setPdfBusy] = useState(false); // đang tạo file PDF
  useDataVersion(); // vẽ lại mỗi khi SRS đổi (chấm thẻ, học ở tab khác…)

  useEffect(() => {
    writeJSON(MARKED_KEY, [...marked]);
  }, [marked]);

  // Đánh dấu đổi ở tab khác hoặc vừa đồng bộ từ máy khác về → đọc lại.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === MARKED_KEY) setMarked(new Set(readJSON(MARKED_KEY, [])));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const inLevel = useMemo(
    () =>
      activeLevel === "all"
        ? kanjiData.kanji
        : kanjiData.kanji.filter((k) => k.level === activeLevel),
    [activeLevel],
  );

  /** Đổi cấp độ: nhóm đang chọn có thể rỗng ở cấp mới → trả về "Tất cả". */
  const pickLevel = (lv) => {
    setActiveLevel(lv);
    const pool = lv === "all" ? kanjiData.kanji : kanjiData.kanji.filter((k) => k.level === lv);
    if (activeCategory !== "all" && !pool.some((k) => k.category === activeCategory)) setActiveCategory("all");
    // Bộ thủ đang lọc có thể không còn chữ nào ở cấp mới → về "tất cả".
    if (
      radicalFilter !== "all" &&
      !pool.some((k) => k.radical?.char === radicalFilter || k.components?.some((c) => c.char === radicalFilter))
    ) {
      setRadicalFilter("all");
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kanjiData.kanji.filter((k) => {
      const matchCat = activeCategory === "all" || k.category === activeCategory;
      const matchLevel = activeLevel === "all" || k.level === activeLevel;
      // Bộ thủ khớp cả khi là bộ chính HOẶC là thành phần cấu tạo — để "lọc chữ
      // có chứa 子" cũng ra kết quả, không chỉ chữ lấy 子 làm bộ.
      const matchRadical =
        radicalFilter === "all" ||
        k.radical?.char === radicalFilter ||
        k.components?.some((c) => c.char === radicalFilter);
      const matchSearch =
        !q ||
        k.char.includes(q) ||
        k.meaning.toLowerCase().includes(q) ||
        k.hanviet?.toLowerCase().includes(q) ||
        k.on.toLowerCase().includes(q) ||
        k.kun.toLowerCase().includes(q) ||
        k.on_romaji?.toLowerCase().includes(q) ||
        k.kun_romaji?.toLowerCase().includes(q);
      return matchCat && matchLevel && matchRadical && matchSearch;
    });
  }, [activeCategory, activeLevel, radicalFilter, search]);

  /**
   * Mở modal của một chữ bất kỳ (mục "Dễ nhầm với"). Chữ đó có thể đang bị bộ lọc
   * ẩn đi — khi ấy bỏ hết bộ lọc: danh sách lúc đó chính là kanjiData.kanji theo
   * đúng thứ tự, nên vị trí tính thẳng trên mảng gốc.
   */
  const openKanji = (id) => {
    const i = filtered.findIndex((k) => k.id === id);
    if (i >= 0) {
      setSelectedIdx(i);
      return;
    }
    setActiveCategory("all");
    setActiveLevel("all");
    setRadicalFilter("all");
    setSearch("");
    setSelectedIdx(kanjiData.kanji.findIndex((k) => k.id === id));
  };

  /** Nhóm bộ thủ để dựng hàng lọc phụ: mỗi bộ kèm Hán Việt + số chữ (trong cấp
   *  độ đang chọn). Đếm theo cùng luật khớp với filter (bộ chính hoặc thành phần). */
  const radicalGroups = useMemo(() => {
    const map = new Map();
    for (const k of inLevel) {
      const r = k.radical;
      if (r?.char && !map.has(r.char)) {
        map.set(r.char, { char: r.char, hanviet: r.hanviet, meaning: r.meaning, variantOf: r.variantOf, count: 0 });
      }
    }
    for (const k of inLevel) {
      const chars = new Set([k.radical?.char, ...(k.components || []).map((c) => c.char)].filter(Boolean));
      for (const ch of chars) if (map.has(ch)) map.get(ch).count++;
    }
    return [...map.values()].sort((a, b) => b.count - a.count || (a.hanviet || "").localeCompare(b.hanviet || ""));
  }, [inLevel]);

  const radicalInfo = radicalFilter === "all" ? null : radicalGroups.find((r) => r.char === radicalFilter);

  const catColor = (id) =>
    kanjiData.categories.find((c) => c.id === id)?.color || "#a78bfa";

  const stats = getStats("kanji", kanjiData.kanji.map((k) => k.id));

  const toggleMark = (id) => {
    setMarked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const markedList = kanjiData.kanji.filter((k) => marked.has(k.id));
  const allFilteredMarked = filtered.length > 0 && filtered.every((k) => marked.has(k.id));

  const markAll = () =>
    setMarked((prev) => {
      const next = new Set(prev);
      filtered.forEach((k) => next.add(k.id));
      return next;
    });

  const unmarkAll = () =>
    setMarked((prev) => {
      const next = new Set(prev);
      filtered.forEach((k) => next.delete(k.id));
      return next;
    });

  // ── Xuất tập viết PDF ──────────────────────────────────────────────────────
  const togglePrintSel = (id) =>
    setPrintSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectAllFiltered = () =>
    setPrintSel((prev) => {
      const next = new Set(prev);
      filtered.forEach((k) => next.add(k.id));
      return next;
    });

  const clearPrintSel = () => setPrintSel(new Set());

  // Mở hộp thoại IN (người dùng tự chọn máy in / lưu PDF thủ công).
  // Nét viết nằm ở file riêng: nạp sẵn khi bật chế độ chọn để lúc bấm In vẫn
  // còn trong cú click (window.open sau await dễ bị trình duyệt chặn pop-up).
  useEffect(() => {
    if (printMode) loadStrokes();
  }, [printMode]);

  const printList = async (list) => {
    if (!list.length) return;
    if (!strokesReady()) await loadStrokes();
    openKanjiPracticeSheet(withStrokes(list), { title: "Tập viết Kanji N5 & N4" });
  };

  // TẢI THẲNG file PDF về máy — không cần thao tác in.
  const downloadPdf = async (list) => {
    if (!list.length || pdfBusy) return;
    setPdfBusy(true);
    try {
      await loadStrokes();
      await exportKanjiPdf(withStrokes(list), { title: "Tập viết Kanji N5 & N4" });
    } catch (err) {
      console.error(err);
      alert("Không tạo được PDF. Bạn thử lại hoặc dùng nút In nhé.");
    } finally {
      setPdfBusy(false);
    }
  };

  const selectedKanji = () => kanjiData.kanji.filter((k) => printSel.has(k.id));

  const startStudy = (list, label, { write = false, daily = false } = {}) => {
    if (!list.length) return;
    const ordered = write || daily ? list : orderForStudy(list, "kanji", kanjiId);
    setStudy({
      label,
      items: ordered.map(write ? kanjiRecallCard : kanjiCard),
      write,
      daily,
    });
  };

  // Điều hướng bàn phím trong modal (Esc do <Modal> lo).
  useEffect(() => {
    if (selectedIdx === null) return;
    const handler = (e) => {
      // Đang gõ ghi chú thì mũi tên phải là di chuyển con trỏ, không phải đổi chữ.
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;

      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        setSelectedIdx((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        setSelectedIdx((i) => Math.max(i - 1, 0));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedIdx, filtered.length]);

  if (study) {
    return (
      <StudyRunner
        items={study.items}
        title={`🃏 ${study.label}`}
        subtitle={study.hint
          ? study.hint
          : study.write
          ? "Nhìn nghĩa, viết chữ theo trí nhớ rồi lật thẻ để đối chiếu."
          : "Nghĩ ra nghĩa hoặc một từ có chữ này trước khi lật thẻ."}
        sessionScope={study.write ? "kanji-write" : undefined}
        persistSession={!study.daily && !study.hint}
        color="#a78bfa"
        onExit={() => {
          setStudy(null);
        }}
      />
    );
  }

  const today = dayKey();
  const ordered = orderForStudy(filtered, "kanji", kanjiId);
  const studied = ordered
    .map((kanji) => ({ kanji, card: getCard("kanji", kanji.id) }))
    .filter(({ card }) => card.box)
    .sort((a, b) => (b.card.lapses || 0) - (a.card.lapses || 0));
  const due = studied.filter(({ card }) => needsReview("kanji", card, today))
    .slice(0, SHORT_SESSION_SIZE).map(({ kanji }) => kanji);
  const newLimit = Math.min(SHORT_SESSION_SIZE - due.length, newQuotaLeft());
  const unseen = newLimit > 0 ? filtered.filter((kanji) => !getCard("kanji", kanji.id).box) : [];
  const fresh = [
    ...unseen.filter((kanji) => kanji.level === "N5"),
    ...unseen.filter((kanji) => kanji.level !== "N5"),
  ].slice(0, newLimit);
  const daily = [...due, ...fresh];
  const writing = studied.slice(0, SHORT_SESSION_SIZE).map(({ kanji }) => kanji);

  return (
    <div>
      <div className="section-header">
        <h2 className="section-title">🈳 Kanji N5 &amp; N4</h2>
        <p className="section-desc">
          {kanjiData.kanji.length} kanji ({LEVELS.map((lv) =>
            `${lv}: ${kanjiData.kanji.filter((k) => k.level === lv).length}`).join(" · ")})
          {" "}· Nhấn vào kanji để xem chi tiết, nét viết và tập viết
          <span className="voc-stat-inline">
            <span style={{ color: "#34d399" }}>✅ {stats.mastered} thuộc</span>
            <span style={{ color: "#facc15" }}>📚 {stats.learning} đang học</span>
            {stats.due > 0 && <span style={{ color: "#22d3ee" }}>📅 {stats.due} tới hạn</span>}
            {marked.size > 0 && <span style={{ color: "#f59e0b" }}>★ {marked.size} đánh dấu</span>}
          </span>
        </p>
      </div>

      <div className="kw-switch" role="group" aria-label="Cách xem">
        <button
          className={`filter-btn ${view === "chars" ? "filter-btn--active" : ""}`}
          style={{ "--c": "#a78bfa" }}
          aria-pressed={view === "chars"}
          onClick={() => setView("chars")}
        >
          🈳 Từng chữ ({kanjiData.kanji.length})
        </button>
        <button
          className={`filter-btn ${view === "words" ? "filter-btn--active" : ""}`}
          style={{ "--c": "#a78bfa" }}
          aria-pressed={view === "words"}
          onClick={() => setView("words")}
        >
          📚 Từ Kanji theo chủ đề ({kanjiWords.length})
        </button>
        <button
          className={`filter-btn ${view === "look" ? "filter-btn--active" : ""}`}
          style={{ "--c": "#a78bfa" }}
          aria-pressed={view === "look"}
          onClick={() => setView("look")}
        >
          🔍 Chữ dễ nhầm ({lookalikeGroups.length} nhóm)
        </button>
      </div>

      {view === "look" && (
        <KanjiLookalikes
          onStudy={(items, label, hint) => setStudy({ label, items, hint })}
          onOpenKanji={openKanji}
        />
      )}

      {view === "words" && (
        <KanjiWords
          onStudy={(items, label, hint) => setStudy({ label, items, hint })}
          onOpenKanji={openKanji}
        />
      )}

      {view === "chars" && (
        <>
      {/* Hành động học */}
      <div className="voc-actions">
        <button
          className="voc-act voc-act--primary"
          style={{ "--c": "#a78bfa" }}
          disabled={!daily.length}
          onClick={() => startStudy(daily, "Ôn Kanji hôm nay", { daily: true })}
        >
          <span className="voc-act__icon" aria-hidden="true">📅</span>
          <span className="voc-act__body">
            <span className="voc-act__title">Ôn Kanji hôm nay</span>
            <span className="voc-act__sub">
              {daily.length ? `${due.length} chữ cần ôn · ${fresh.length} chữ mới` : "Bộ lọc này chưa có chữ cần ôn hoặc chữ mới theo lịch"}
            </span>
          </span>
        </button>
        <button
          className="voc-act"
          style={{ "--c": "#22d3ee" }}
          disabled={!writing.length}
          onClick={() => startStudy(writing, "Viết Kanji từ trí nhớ", { write: true })}
        >
          <span className="voc-act__icon" aria-hidden="true">✍️</span>
          <span className="voc-act__body">
            <span className="voc-act__title">Viết từ trí nhớ</span>
            <span className="voc-act__sub">
              {writing.length ? `${writing.length} chữ đã học · ưu tiên chữ hay quên` : "Học vài chữ trước để mở bài viết"}
            </span>
          </span>
        </button>
        <button
          className="voc-act"
          style={{ "--c": "#a78bfa" }}
          onClick={() => startStudy(filtered, `Flashcard (${filtered.length} kanji)`)}
        >
          <span className="voc-act__icon" aria-hidden="true">🃏</span>
          <span className="voc-act__body">
            <span className="voc-act__title">Học flashcard</span>
            <span className="voc-act__sub">{filtered.length} kanji · ưu tiên thẻ tới hạn</span>
          </span>
        </button>
        <button
          className="voc-act"
          style={{ "--c": "#f59e0b" }}
          disabled={markedList.length === 0}
          title="Học lại những chữ bạn đã đánh dấu"
          onClick={() => startStudy(markedList, `Kanji đã đánh dấu (${markedList.length})`)}
        >
          <span className="voc-act__icon" aria-hidden="true">★</span>
          <span className="voc-act__body">
            <span className="voc-act__title">Đã đánh dấu</span>
            <span className="voc-act__sub">
              {markedList.length > 0 ? `${markedList.length} kanji` : "Chưa đánh dấu chữ nào"}
            </span>
          </span>
        </button>
        <button
          className={`voc-act ${showQuiz ? "is-on" : ""}`}
          style={{ "--c": "#f472b6" }}
          aria-pressed={showQuiz}
          onClick={() => setShowQuiz((v) => !v)}
        >
          <span className="voc-act__icon" aria-hidden="true">🎯</span>
          <span className="voc-act__body">
            <span className="voc-act__title">Luyện tập</span>
            <span className="voc-act__sub">Từ Kanji → cách đọc · nghĩa → Kanji · chữ dễ nhầm</span>
          </span>
        </button>
      </div>

      {showQuiz && <QuizHub tab="kanji" color="#a78bfa" onClose={() => setShowQuiz(false)} />}

      {/* Bảng lọc gộp: tìm kiếm + cấp độ + nhóm + bộ thủ trong một khối */}
      <div className="filters">
        <div className="search-box">
          <span className="search-box__icon">🔍</span>
          <input
            type="text"
            placeholder="Tìm kanji (chữ, nghĩa, Hán Việt, cách đọc)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <FilterRow label="Cấp độ">
          <button
            className={`filter-btn ${activeLevel === "all" ? "filter-btn--active" : ""}`}
            style={{ "--c": "#a78bfa" }}
            onClick={() => pickLevel("all")}
          >
            🌐 Tất cả ({kanjiData.kanji.length})
          </button>
          {LEVELS.map((lv) => (
            <button
              key={lv}
              className={`filter-btn ${activeLevel === lv ? "filter-btn--active" : ""}`}
              style={{ "--c": LEVEL_COLOR[lv] || "#a78bfa" }}
              onClick={() => pickLevel(lv)}
            >
              {lv} ({kanjiData.kanji.filter((k) => k.level === lv).length})
            </button>
          ))}
        </FilterRow>

        <FilterRow label="Nhóm">
          <button
            className={`filter-btn ${activeCategory === "all" ? "filter-btn--active" : ""}`}
            style={{ "--c": "#a78bfa" }}
            onClick={() => setActiveCategory("all")}
          >
            🌐 Tất cả ({inLevel.length})
          </button>
          {kanjiData.categories.map((cat) => {
            // Đếm theo cấp độ đang chọn — nếu không thì nút hiện số của cả bộ
            // trong khi lưới bên dưới chỉ có một phần, rất dễ hiểu nhầm.
            const count = inLevel.filter((k) => k.category === cat.id).length;
            if (count === 0) return null;
            return (
              <button
                key={cat.id}
                className={`filter-btn ${activeCategory === cat.id ? "filter-btn--active" : ""}`}
                style={{ "--c": cat.color }}
                onClick={() => setActiveCategory(cat.id)}
              >
                {cat.icon} {cat.label} ({count})
              </button>
            );
          })}
        </FilterRow>

      {/* Lọc phụ theo bộ thủ — thu gọn, mở khi cần. Bộ thủ là công cụ giải mã,
          nên để dạng optional chứ không phải cách duyệt chính. */}
      <details className="k-radfilter">
        <summary className="k-radfilter__summary">
          <span>🧩 Lọc theo bộ thủ</span>
          {radicalInfo ? (
            <span className="k-radfilter__active">
              {radicalInfo.char} · {radicalInfo.hanviet}
              <span
                className="k-radfilter__clear"
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.preventDefault();
                  setRadicalFilter("all");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setRadicalFilter("all");
                  }
                }}
                title="Bỏ lọc bộ thủ"
              >
                ✕
              </span>
            </span>
          ) : (
            <span className="k-radfilter__hint">{radicalGroups.length} bộ</span>
          )}
        </summary>
        <div className="k-radfilter__cloud">
          {radicalGroups.map((r) => (
            <button
              key={r.char}
              className={`k-radchip ${radicalFilter === r.char ? "is-on" : ""}`}
              onClick={() => setRadicalFilter(radicalFilter === r.char ? "all" : r.char)}
              title={`${r.hanviet}${r.variantOf ? ` (bộ ${r.variantOf})` : ""} — ${r.meaning}`}
            >
              <span className="k-radchip__char">{r.char}</span>
              <span className="k-radchip__hv">{r.hanviet}</span>
              <span className="k-radchip__n">{r.count}</span>
            </button>
          ))}
        </div>
      </details>
      </div>

      <div className="k-toolbar">
        {!allFilteredMarked ? (
          <button className="k-btn k-btn--mark" onClick={markAll}>
            <span aria-hidden="true">★</span> Đánh dấu tất cả
          </button>
        ) : (
          <button className="k-btn k-btn--mark is-on" onClick={unmarkAll}>
            <span aria-hidden="true">☆</span> Bỏ đánh dấu tất cả
          </button>
        )}

        <button
          className={`k-btn k-btn--print ${printMode ? "is-on" : ""}`}
          onClick={() => setPrintMode((v) => !v)}
          title="Chọn kanji rồi xuất PDF tập viết để in"
        >
          <span aria-hidden="true">🖨️</span>
          {printMode ? "Đóng chế độ chọn" : "Xuất tập viết PDF"}
        </button>
      </div>

      {printMode && (
        <div className="k-printbar" role="region" aria-label="Xuất tập viết PDF">
          <div className="k-printbar__info">
            <span className="k-printbar__count">{printSel.size}</span>
            <span className="k-printbar__label">
              {printSel.size > 0 ? "kanji đã chọn" : "chưa chọn chữ nào"}
              <small>Nhấn vào ô kanji bên dưới để chọn/bỏ</small>
            </span>
          </div>

          <div className="k-printbar__actions">
            <button
              className="k-btn k-btn--primary"
              disabled={printSel.size === 0 || pdfBusy}
              onClick={() => downloadPdf(selectedKanji())}
              title="Tạo và tải thẳng file PDF về máy"
            >
              {pdfBusy ? (
                <>
                  <span className="k-spin" aria-hidden="true" /> Đang tạo…
                </>
              ) : (
                <>
                  <span aria-hidden="true">⬇️</span> Xuất PDF
                  {printSel.size > 0 ? ` (${printSel.size})` : ""}
                </>
              )}
            </button>
            <button
              className="k-btn k-btn--soft"
              disabled={printSel.size === 0 || pdfBusy}
              onClick={() => printList(selectedKanji())}
              title="Mở hộp thoại in để tự chọn máy in"
            >
              🖨️ In
            </button>

            <span className="k-printbar__sep" aria-hidden="true" />

            <button
              className="k-btn k-btn--soft"
              disabled={pdfBusy}
              onClick={selectAllFiltered}
              title={`Chọn toàn bộ ${filtered.length} chữ đang hiển thị`}
            >
              ✓ Chọn hết ({filtered.length})
            </button>
            <button
              className="k-btn k-btn--soft"
              disabled={printSel.size === 0 || pdfBusy}
              onClick={clearPrintSel}
            >
              ✕ Bỏ chọn
            </button>
            <button
              className="k-btn k-btn--ghost"
              disabled={pdfBusy}
              onClick={() => downloadPdf(filtered)}
              title="Tải PDF toàn bộ danh sách đang lọc, không cần chọn tay"
            >
              📚 Xuất cả bộ lọc
            </button>
          </div>
        </div>
      )}

      <div className="k-legend">
        <span className="k-legend__item">
          <span className="k-legend__sq" style={{ "--c": "var(--accent-yellow)" }}>■</span>
          Âm On (Hán-Nhật)
        </span>
        <span className="k-legend__item">
          <span className="k-legend__sq" style={{ "--c": "var(--accent-cyan)" }}>■</span>
          Âm Kun (thuần Nhật)
        </span>
        <span className="k-legend__item">
          <span className="k-legend__sq" style={{ "--c": "var(--accent-orange)" }}>■</span>
          Âm Hán Việt
        </span>
        <span className="k-legend__item">
          <span className="k-legend__sym" style={{ "--c": "#f59e0b" }}>★</span>
          Đã đánh dấu
        </span>
        <span className="k-legend__item">
          <span className="k-legend__sym" style={{ "--c": "#22c55e" }}>✓</span>
          Đã thuộc (SRS đạt L{MASTERED_BOX})
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon">🈳</div>
          <p className="empty-state__text">Không tìm thấy kanji nào.</p>
        </div>
      ) : (
        <div className="kanji-grid">
          {filtered.map((k, idx) => {
            const status = getStatus(getCard("kanji", k.id));
            return (
              <div
                key={k.id}
                className={`kanji-card kj-${status} ${
                  printMode && printSel.has(k.id) ? "kj-picked" : ""
                }`}
                style={{
                  "--card-color": catColor(k.category),
                  animationDelay: `${Math.min(idx, 30) * 30}ms`,
                }}
                onClick={() =>
                  printMode ? togglePrintSel(k.id) : setSelectedIdx(idx)
                }
              >
                {printMode ? (
                  <span
                    className={`k-card__pick ${printSel.has(k.id) ? "is-on" : ""}`}
                    aria-hidden="true"
                  >
                    {printSel.has(k.id) ? "✓" : ""}
                  </span>
                ) : (
                  <button
                    className={`k-card__mark ${marked.has(k.id) ? "is-on" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleMark(k.id);
                    }}
                    title={marked.has(k.id) ? "Bỏ đánh dấu" : "Đánh dấu"}
                  >
                    ★
                  </button>
                )}
                {/* Cấp độ + trạng thái nằm chung một hàng góc trái để không đè lên nhau */}
                <div className="k-card__tags">
                  <span className="k-card__level" style={{ "--c": LEVEL_COLOR[k.level] }}>
                    {k.level}
                  </span>
                  {status === "mastered" && <span className="k-card__learned">✓</span>}
                  {status === "learning" && <span className="k-card__learning">📚</span>}
                </div>
                <span className="kanji-char">{k.char}</span>
                {k.hanviet && <div className="kanji-hanviet">{k.hanviet}</div>}
                <div className="kanji-meaning">{k.meaning}</div>
                <div className="kanji-readings">
                  <span className="kanji-on">On: {k.on}</span>
                  <span className="kanji-kun">Kun: {k.kun}</span>
                </div>
                <div className="kanji-readings k-readings--romaji">
                  <span className="k-romaji">{k.on_romaji}</span>
                  <span className="k-romaji">{k.kun_romaji}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

        </>
      )}

      {selectedIdx !== null && filtered[selectedIdx] && (
        <KanjiModal
          kanji={filtered[selectedIdx]}
          idx={selectedIdx}
          total={filtered.length}
          onClose={() => {
            setSelectedIdx(null);
          }}
          onPrev={() => setSelectedIdx((i) => Math.max(i - 1, 0))}
          onNext={() => setSelectedIdx((i) => Math.min(i + 1, filtered.length - 1))}
          catColor={catColor(filtered[selectedIdx].category)}
          isMarked={marked.has(filtered[selectedIdx].id)}
          onToggleMark={() => toggleMark(filtered[selectedIdx].id)}
          onFilterRadical={(ch) => {
            setSelectedIdx(null);
            setView("chars");
            setActiveCategory("all");
            setRadicalFilter(ch);
          }}
          onOpenKanji={openKanji}
        />
      )}
    </div>
  );
}

// ─── Stroke Animator ──────────────────────────────────────────────────────────

function StrokeOrderAnimator({ strokes, catColor }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const pathRefs = useRef([]);
  const timersRef = useRef([]);
  const STROKE_MS = 550;
  const GAP_MS = 120;

  function clearTimers() {
    // Xoá tại chỗ (không thay mảng mới) để cleanup của effect giữ đúng mảng này.
    timersRef.current.forEach(clearTimeout);
    timersRef.current.length = 0;
  }
  function getLen(el) {
    try {
      return el.getTotalLength();
    } catch {
      return 100;
    }
  }

  function animate() {
    clearTimers();
    setIsPlaying(true);
    setCurrent(0);
    pathRefs.current.forEach((el) => {
      if (!el) return;
      el.style.transition = "none";
      const len = getLen(el);
      el.setAttribute("stroke-dasharray", len);
      el.setAttribute("stroke-dashoffset", len);
      el.setAttribute("stroke", "rgba(180,180,180,0.25)");
      el.setAttribute("stroke-width", "3");
    });
    strokes.forEach((_, i) => {
      const t1 = setTimeout(
        () => {
          setCurrent(i + 1);
          const el = pathRefs.current[i];
          if (!el) return;
          el.setAttribute("stroke", catColor);
          el.setAttribute("stroke-width", "4.5");
          el.style.transition = `stroke-dashoffset ${STROKE_MS}ms cubic-bezier(0.3,0,0.2,1)`;
          el.setAttribute("stroke-dashoffset", "0");
          const t2 = setTimeout(() => {
            el.setAttribute("stroke", catColor + "bb");
            el.setAttribute("stroke-width", "3.5");
            el.style.transition = "stroke 300ms, stroke-width 300ms";
          }, STROKE_MS + 60);
          timersRef.current.push(t2);
        },
        i * (STROKE_MS + GAP_MS),
      );
      timersRef.current.push(t1);
    });
    const done = strokes.length * (STROKE_MS + GAP_MS) + STROKE_MS + 200;
    const tEnd = setTimeout(() => {
      setIsPlaying(false);
      setCurrent(strokes.length);
    }, done);
    timersRef.current.push(tEnd);
  }

  function showAll() {
    clearTimers();
    setIsPlaying(false);
    setCurrent(strokes.length);
    pathRefs.current.forEach((el) => {
      if (!el) return;
      const len = getLen(el);
      el.style.transition = "none";
      el.setAttribute("stroke-dasharray", len);
      el.setAttribute("stroke-dashoffset", "0");
      el.setAttribute("stroke", catColor + "bb");
      el.setAttribute("stroke-width", "3.5");
    });
  }

  // Tự vẽ khi đổi chữ. `animate` là hàm mới mỗi lần render nên đi qua ref, để
  // effect chỉ chạy lại khi bộ nét thật sự đổi.
  const animateRef = useRef(animate);
  useEffect(() => {
    animateRef.current = animate;
  });
  useEffect(() => {
    if (!strokes || strokes.length === 0) return undefined;
    const timers = timersRef.current;
    const t = setTimeout(() => animateRef.current(), 200);
    return () => {
      clearTimeout(t);
      timers.forEach(clearTimeout);
      timers.length = 0;
    };
  }, [strokes]);

  if (!strokes || strokes.length === 0) return null;

  return (
    <div className="k-stroke" style={{ "--c": catColor }}>
      <div className="k-stroke__title">
        ✍️ Thứ tự nét viết
        <span className="k-stroke__count">
          {current}/{strokes.length} nét
        </span>
      </div>
      <div className="k-stroke__body">
        <div className="k-stroke__canvas">
          <svg className="k-stroke__grid" viewBox="0 0 168 168">
            <line x1="84" y1="0" x2="84" y2="168" stroke={catColor} strokeWidth="1" strokeDasharray="5 4" />
            <line x1="0" y1="84" x2="168" y2="84" stroke={catColor} strokeWidth="1" strokeDasharray="5 4" />
            <line x1="0" y1="0" x2="168" y2="168" stroke={catColor} strokeWidth="0.5" strokeDasharray="3 5" />
            <line x1="168" y1="0" x2="0" y2="168" stroke={catColor} strokeWidth="0.5" strokeDasharray="3 5" />
          </svg>
          <svg viewBox="0 0 109 109" xmlns="http://www.w3.org/2000/svg" className="k-stroke__svg">
            {strokes.map((d, i) => (
              <path
                key={i}
                ref={(el) => (pathRefs.current[i] = el)}
                d={d}
                fill="none"
                stroke="rgba(180,180,180,0.25)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="999"
                strokeDashoffset="999"
              />
            ))}
          </svg>
        </div>
        <div className="k-stroke__dots">
          {strokes.map((_, i) => (
            <div key={i} className={`k-stroke__dot ${i < current ? "is-done" : ""}`}>
              {i + 1}
            </div>
          ))}
        </div>
        <div className="k-stroke__btns">
          <button className="k-stroke__play" onClick={animate} disabled={isPlaying}>
            {isPlaying ? "⏳ Đang vẽ..." : "▶ Vẽ lại"}
          </button>
          <button className="k-stroke__all" onClick={showAll} disabled={isPlaying}>
            Xem tất cả
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────────

function KanjiModal({
  kanji,
  idx,
  total,
  onClose,
  onPrev,
  onNext,
  catColor,
  isMarked,
  onToggleMark,
  onRated,
  onFilterRadical,
  onOpenKanji,
}) {
  const [tab, setTab] = useState("info"); // info | write
  const strokes = useKanjiStrokes(kanji.id);
  const looks = groupsWithKanji(kanji.char);
  // Chữ đã có trong nhóm soạn sẵn thì không lặp lại ở danh sách tự tìm.
  const inLooks = new Set(looks.flatMap((g) => [...g.chars]));
  const similar = similarKanji(kanji.id, 4).filter(({ kanji: o }) => !inLooks.has(o.char));
  const card = getCard("kanji", kanji.id);
  const status = getStatus(card);
  // Từ đã nằm ở "Ví dụ từ ghép" thì không lặp lại ở hai mục dưới.
  const { common, related } = useMemo(() => {
    const seen = new Set(kanji.examples.map((e) => e.word));
    const fresh = wordsWithKanji(kanji.char).filter((w) => !seen.has(w.word));
    fresh.forEach((w) => seen.add(w.word));
    return {
      common: fresh,
      related: vocabWithKanji(kanji.char).filter((w) => !seen.has(w.kanji || w.japanese)),
    };
  }, [kanji]);

  // Tách chữ thành các mảnh có nghĩa. Đảm bảo bộ thủ luôn xuất hiện: nếu bộ là
  // một chữ khác mà KanjiVG không tách ra ở cấp 1 (来→木, 合→人) thì chèn thêm;
  // nếu bộ chính là chính chữ đó (見, 立…) thì để nguyên các thành phần con.
  const pieces = (() => {
    const comps = kanji.components ? [...kanji.components] : [];
    const r = kanji.radical;
    if (r && r.char !== kanji.char && !comps.some((c) => c.char === r.char)) {
      comps.unshift({ char: r.char, hanviet: r.hanviet, meaning: r.meaning, isRadical: true });
    }
    if (!comps.length && r) {
      comps.push({ char: r.char, hanviet: r.hanviet, meaning: r.meaning, isRadical: true });
    }
    return comps;
  })();

  const rate = (rating) => {
    rateCard("kanji", kanji.id, rating);
    onRated?.();
  };

  return (
    <Modal
      onClose={onClose}
      label={`Chi tiết kanji ${kanji.char} — ${kanji.meaning}`}
      className="kanji-modal-overlay"
      panelClassName="kanji-modal"
      panelStyle={{ "--c": catColor }}
    >
        <button className="kanji-modal__close" onClick={onClose} aria-label="Đóng">✕</button>

        <div className="kanji-character">
          <div className="km-cat-row">
            <span className="km-level" style={{ "--lc": LEVEL_COLOR[kanji.level] }}>
              {kanji.level}
            </span>
            <span className="km-cat">
              {kanjiData.categories.find((c) => c.id === kanji.category)?.icon}{" "}
              {kanjiData.categories.find((c) => c.id === kanji.category)?.label}
            </span>
            <span className="km-pos">{idx + 1}/{total}</span>
          </div>

          <div className="kanji-modal__char">{kanji.char}</div>
          {kanji.hanviet && (
            <div className="km-hanviet">
              <span className="km-hanviet__label">Hán Việt</span>
              <span className="km-hanviet__value">{kanji.hanviet}</span>
            </div>
          )}
          <div className="kanji-modal__meaning">{kanji.meaning}</div>

          <div className="stroke-number">
            <span>Số nét: {kanji.stroke}</span>
            <span className={`km-srs km-srs--${status}`}>
              {status === "new" ? "🆕 Chưa học" : status === "mastered" ? "✅ Đã thuộc" : `📚 Đang học · L${card.box}`}
            </span>
          </div>

          {/* Chuyển giữa xem nét mẫu và tự tập viết */}
          <div className="km-tabs">
            <button className={`km-tab ${tab === "info" ? "is-on" : ""}`} onClick={() => setTab("info")}>
              ✍️ Nét mẫu
            </button>
            <button className={`km-tab ${tab === "write" ? "is-on" : ""}`} onClick={() => setTab("write")}>
              🖊 Tập viết
            </button>
          </div>

          {tab === "info" ? (
            <StrokeOrderAnimator strokes={strokes} catColor={catColor} />
          ) : (
            <WritePad strokes={strokes} char={kanji.char} color={catColor} />
          )}
          <div className="km-credit">
            Nét viết:{" "}
            <a href="https://kanjivg.tagaini.net" target="_blank" rel="noreferrer">
              KanjiVG
            </a>{" "}
            · giấy phép{" "}
            <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">
              CC BY-SA 3.0
            </a>
          </div>

          <div className="kanji-modal__readings">
            <div className="kanji-modal__reading-group">
              <div className="kanji-modal__reading-label">Âm On</div>
              <div className="kanji-modal__reading-value km-on">{kanji.on}</div>
              <div className="km-reading-romaji">{kanji.on_romaji}</div>
            </div>
            <div className="km-divider" />
            <div className="kanji-modal__reading-group">
              <div className="kanji-modal__reading-label">Âm Kun</div>
              <div className="kanji-modal__reading-value km-kun">{kanji.kun}</div>
              <div className="km-reading-romaji">{kanji.kun_romaji}</div>
            </div>
          </div>
        </div>

        <div className="kanji-evidence">
          {/* 🧩 Bộ thủ & thành phần — công cụ "hiểu theo bộ thủ": tách chữ thành
              các mảnh có nghĩa, bấm được để xem chữ khác cùng bộ. */}
          {kanji.radical && pieces.length > 0 && (
            <div className="km-decomp">
              <div className="km-examples-label">🧩 Bộ thủ &amp; thành phần</div>
              <div className="km-decomp__pieces">
                {pieces.map((p, i) => (
                  <button
                    key={p.char + i}
                    className={`km-piece ${p.isRadical ? "is-radical" : ""}`}
                    onClick={() => onFilterRadical?.(p.char)}
                    title={`Xem các kanji khác có ${p.char}`}
                  >
                    <span className="km-piece__char">{p.char}</span>
                    <span className="km-piece__meta">
                      <span className="km-piece__hv">
                        {p.isRadical && <span className="km-piece__tag">bộ</span>}
                        {p.hanviet}
                        {p.isRadical && kanji.radical.variantOf ? ` · ${kanji.radical.variantOf}` : ""}
                      </span>
                      {p.meaning && <span className="km-piece__mean">{p.meaning}</span>}
                    </span>
                  </button>
                ))}
              </div>
              <div className="km-decomp__hint">Bấm một mảnh để lọc các kanji khác cùng bộ →</div>
            </div>
          )}

          {looks.length > 0 && (
            <div className="km-similar">
              <div className="km-examples-label">🔍 Cách phân biệt với chữ giống</div>
              {looks.map((g) => (
                <div key={g.id} className="km-look">
                  <p className="km-look__tip">💡 {g.tip}</p>
                  {g.items.map(({ kanji: o, note }) => (
                    <div key={o.id} className={`km-look__row ${o.id === kanji.id ? "is-self" : ""}`}>
                      <button
                        lang="ja"
                        disabled={o.id === kanji.id}
                        onClick={() => onOpenKanji?.(o.id)}
                        title={o.id === kanji.id ? undefined : `Mở chữ ${o.char}`}
                      >
                        {o.char}
                      </button>
                      <span>{note}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* ⚠️ Chữ trông giống — ẩn khi không có chữ nào đủ giống (không ghép gượng). */}
          {similar.length > 0 && (
            <div className="km-similar">
              <div className="km-examples-label">⚠️ Dễ nhầm với</div>
              <div className="km-decomp__pieces">
                {similar.map(({ kanji: o }) => (
                  <button
                    key={o.id}
                    className="km-piece"
                    onClick={() => onOpenKanji?.(o.id)}
                    title={`Mở chữ ${o.char}`}
                  >
                    <span className="km-piece__char">{o.char}</span>
                    <span className="km-piece__meta">
                      {o.hanviet && <span className="km-piece__hv">{o.hanviet}</span>}
                      <span className="km-piece__mean">{o.meaning}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {kanji.mnemonic && <div className="kanji-modal__mnemonic">{kanji.mnemonic}</div>}

          <div className="km-examples-label">Ví dụ từ ghép</div>
          <div className="kanji-modal__examples">
            {kanji.examples.map((ex, i) => (
              <div key={i} className="kanji-modal__example">
                <div>
                  <div className="kanji-modal__example-word">
                    {ex.word}
                    <SpeakButton text={ex.reading} size="sm" />
                  </div>
                  <div className="kanji-modal__example-reading">{ex.reading}</div>
                </div>
                <div className="kanji-modal__example-meaning">{ex.meaning}</div>
              </div>
            ))}
          </div>

          {common.length > 0 && (
            <div className="km-related">
              <div className="km-examples-label">Từ thường gặp có chữ {kanji.char}</div>
              <div className="kanji-modal__examples">
                {common.map((w) => {
                  const level = wordLevels.find((l) => l.id === w.level);
                  return (
                    <div key={w.id} className="kanji-modal__example">
                      <div>
                        <div className="kanji-modal__example-word">
                          {w.word}
                          <SpeakButton text={w.reading} size="sm" />
                          <span className="km-words__level" style={{ "--c": level.color }}>{level.label}</span>
                        </div>
                        <div className="kanji-modal__example-reading">{w.reading}</div>
                      </div>
                      <div className="kanji-modal__example-meaning">{w.meaning}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Liên kết chéo: từ vựng N5 dùng kanji này */}
          {related.length > 0 && (
            <div className="km-related">
              <div className="km-examples-label">Từ vựng N5 có chữ {kanji.char}</div>
              <div className="km-related__list">
                {related.map((w) => (
                  <span key={w.id} className="km-related__item" title={w.meaning}>
                    <strong>{w.kanji || w.japanese}</strong>
                    <em>{w.meaning}</em>
                  </span>
                ))}
              </div>
            </div>
          )}

          <NoteBox kind="kanji" id={kanji.id} placeholder="Cách nhớ riêng của bạn cho chữ này…" />

          {/* Chấm thẳng vào SRS — 3 mức như mọi deck khác */}
          <div className="km-rate">
            <div className="km-rate__label">Bạn nhớ chữ này tới đâu?</div>
            <div className="km-rate__btns">
              <button className="km-rate__btn is-forget" onClick={() => rate("forget")}>😟 Quên</button>
              <button className="km-rate__btn is-vague" onClick={() => rate("vague")}>🤔 Mơ hồ</button>
              <button className="km-rate__btn is-remember" onClick={() => rate("remember")}>😎 Nhớ</button>
            </div>
          </div>

          <div className="km-actions">
            <button
              className={`km-actbtn km-actbtn--mark ${isMarked ? "is-on" : ""}`}
              onClick={onToggleMark}
            >
              {isMarked ? "★ Bỏ đánh dấu" : "☆ Đánh dấu"}
            </button>
          </div>

          <div className="km-nav">
            <button className="km-navbtn" onClick={onPrev} disabled={idx === 0}>‹ Trước</button>
            <span className="km-nav__hint">← → chuyển chữ · Esc đóng</span>
            <button className="km-navbtn" onClick={onNext} disabled={idx >= total - 1}>Tiếp ›</button>
          </div>
        </div>
    </Modal>
  );
}
