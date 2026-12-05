import { useEffect, useMemo, useState } from "react";
import { getCard, getStats, getStatus, orderForStudy } from "../lib/srs";
import { kanjiWordCard, kanjiWords, wordLevels, wordTopics } from "../lib/kanjiWords";
import { buildQuiz } from "../lib/quizgen";
import { useDataVersion } from "../lib/useDataVersion";
import { readJSON, writeJSON } from "../lib/storage";
import FilterRow from "./common/FilterRow";
import SpeakButton from "./common/SpeakButton";

const SESSION_SIZE = 10;
const QUIZ_SIZE = 20;
const EXAM = "n5"; // bộ "Luyện thi N5": lấy xuyên chủ đề theo cờ `n5`
const MARKED = "marked"; // các từ đã đánh dấu, lấy xuyên chủ đề
const MARKED_KEY = "kanji_word_marked";
const wordId = (w) => w.id;
const examWords = kanjiWords.filter((w) => w.n5);

// Học xong một phiên, tab Kanji vẽ lại component này từ đầu — nhớ bộ đang xem để
// quay về đúng chỗ (vd. danh sách đã đánh dấu) thay vì nhảy về bộ N5.
const lastView = { topicId: EXAM, levelId: "all" };

/**
 * Từ Kanji chia theo chủ đề (trong mỗi chủ đề đi từ thông dụng đến nâng cao), cộng
 * bộ "Luyện thi N5" gom các từ hay ra đề, kèm hai dạng câu hỏi của phần chữ Hán.
 */
export default function KanjiWords({ onStudy, onOpenKanji }) {
  const [topicId, setTopicIdState] = useState(lastView.topicId);
  const [levelId, setLevelIdState] = useState(lastView.levelId); // mức độ, hoặc "tricky" ở bộ N5
  const setTopicId = (id) => setTopicIdState((lastView.topicId = id));
  const setLevelId = (id) => setLevelIdState((lastView.levelId = id));
  const [search, setSearch] = useState("");
  const [hidden, setHidden] = useState(false);
  const [shown, setShown] = useState(() => new Set()); // từ đã mở khi đang che
  const [marked, setMarked] = useState(() => new Set(readJSON(MARKED_KEY, [])));
  useDataVersion();

  // Đánh dấu đổi ở tab khác hoặc vừa đồng bộ từ máy khác về → đọc lại.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === MARKED_KEY) setMarked(new Set(readJSON(MARKED_KEY, [])));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const saveMarked = (next) => {
    setMarked(next);
    writeJSON(MARKED_KEY, [...next]);
  };
  const toggleMark = (id) => {
    const next = new Set(marked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    saveMarked(next);
  };
  const markedWords = kanjiWords.filter((w) => marked.has(w.id));

  const q = search.trim().toLowerCase();
  const exam = !q && topicId === EXAM;
  const onlyMarked = !q && topicId === MARKED;
  const crossTopic = exam || onlyMarked; // hai bộ này nhóm theo chủ đề
  const topic = wordTopics.find((t) => t.id === topicId);

  // Có từ khoá thì tìm trong mọi chủ đề; không thì chỉ hiện bộ đang chọn.
  const inTopic = useMemo(() => {
    if (q) return kanjiWords.filter((w) =>
      [w.word, w.reading, w.meaning, w.hanviet || ""].some((s) => s.toLowerCase().includes(q)));
    if (topicId === EXAM) return examWords;
    if (topicId === MARKED) return kanjiWords.filter((w) => marked.has(w.id));
    return kanjiWords.filter((w) => w.topic === topicId);
  }, [q, topicId, marked]);

  const list = levelId === "all" ? inTopic
    : levelId === "tricky" ? inTopic.filter((w) => w.note)
    : inTopic.filter((w) => w.level === levelId);
  const stats = getStats("kanji", list.map(wordId));
  const session = orderForStudy(list, "kanji", wordId).slice(0, SESSION_SIZE);
  const title = q ? `“${search.trim()}”` : exam ? "Luyện thi N5" : onlyMarked ? "Đã đánh dấu" : topic.label;
  const allMarked = list.length > 0 && list.every((w) => marked.has(w.id));

  // Bộ N5 và bộ đã đánh dấu đi theo chủ đề; các chủ đề thường đi theo mức độ.
  const groups = crossTopic
    ? wordTopics.map((t) => ({ id: t.id, title: `${t.icon} ${t.label}`, color: t.color, words: list.filter((w) => w.topic === t.id) }))
    : wordLevels.map((l) => ({ id: l.id, title: l.label, hint: l.hint, color: l.color, words: list.filter((w) => w.level === l.id) }));

  const pick = (id) => {
    setTopicId(id);
    setSearch("");
    setLevelId("all");
  };

  const startQuiz = (setId, prefix, label, hint) => {
    const ids = new Set(list.map((w) => `${prefix}${w.word}`));
    const items = buildQuiz(setId).filter((it) => ids.has(it.id));
    const ordered = orderForStudy(items, "kanji", (it) => it.id).slice(0, QUIZ_SIZE);
    if (ordered.length) onStudy(ordered, label, hint);
  };

  const toggleHidden = () => {
    setHidden((v) => !v);
    setShown(new Set());
  };

  return (
    <div className="kw">
      <div className="filters">
        <div className="search-box">
          <span className="search-box__icon">🔍</span>
          <input
            type="text"
            placeholder="Tìm từ trong mọi chủ đề (Kanji, kana, nghĩa, Hán Việt)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <FilterRow label="Chủ đề" collapsedLines={5}>
          <button
            className={`filter-btn ${exam ? "filter-btn--active" : ""}`}
            style={{ "--c": "#ff4757" }}
            onClick={() => pick(EXAM)}
          >
            🎯 Luyện thi N5 ({examWords.length})
          </button>
          <button
            className={`filter-btn ${onlyMarked ? "filter-btn--active" : ""}`}
            style={{ "--c": "#f59e0b" }}
            onClick={() => pick(MARKED)}
          >
            ★ Đã đánh dấu ({markedWords.length})
          </button>
          {wordTopics.map((t) => (
            <button
              key={t.id}
              className={`filter-btn ${!q && topicId === t.id ? "filter-btn--active" : ""}`}
              style={{ "--c": t.color }}
              onClick={() => pick(t.id)}
            >
              {t.icon} {t.label} ({kanjiWords.filter((w) => w.topic === t.id).length})
            </button>
          ))}
        </FilterRow>

        <FilterRow label={crossTopic ? "Lọc" : "Mức độ"}>
          <button
            className={`filter-btn ${levelId === "all" ? "filter-btn--active" : ""}`}
            style={{ "--c": "#a78bfa" }}
            onClick={() => setLevelId("all")}
          >
            Tất cả ({inTopic.length})
          </button>
          {onlyMarked ? (
            wordLevels.map((l) => (
              <button
                key={l.id}
                className={`filter-btn ${levelId === l.id ? "filter-btn--active" : ""}`}
                style={{ "--c": l.color }}
                onClick={() => setLevelId(l.id)}
              >
                {l.label} ({inTopic.filter((w) => w.level === l.id).length})
              </button>
            ))
          ) : exam ? (
            <button
              className={`filter-btn ${levelId === "tricky" ? "filter-btn--active" : ""}`}
              style={{ "--c": "#facc15" }}
              onClick={() => setLevelId("tricky")}
            >
              ⚠️ Dễ đọc nhầm ({inTopic.filter((w) => w.note).length})
            </button>
          ) : (
            wordLevels.map((l) => (
              <button
                key={l.id}
                className={`filter-btn ${levelId === l.id ? "filter-btn--active" : ""}`}
                style={{ "--c": l.color }}
                onClick={() => setLevelId(l.id)}
              >
                {l.label} {l.hint} ({inTopic.filter((w) => w.level === l.id).length})
              </button>
            ))
          )}
        </FilterRow>
      </div>

      {exam && (
        <p className="kw-intro">
          Những từ Kanji hay ra trong đề N5. Phần chữ Hán của đề có hai dạng:{" "}
          <strong lang="ja">漢字読み</strong> (nhìn Kanji, chọn cách đọc) và{" "}
          <strong lang="ja">表記</strong> (nhìn hiragana, chọn Kanji). Đáp án nhiễu thường chỉ
          khác một chút: âm dài, っ, âm đục, hoặc một chữ trông gần giống.
        </p>
      )}

      <div className="k-toolbar">
        <button
          className="k-btn k-btn--primary"
          disabled={!session.length}
          onClick={() => onStudy(session.map(kanjiWordCard), `Từ Kanji: ${title}`, "Nhìn mặt chữ, tự nhớ cách đọc và nghĩa rồi mới lật thẻ.")}
        >
          🃏 Học {session.length} từ
        </button>
        {exam && (
          <>
            <button
              className="k-btn k-btn--soft"
              disabled={!list.length}
              onClick={() => startQuiz("kanji-n5-read", "kw:", "N5 · 漢字読み: chọn cách đọc", "Nhìn từ Kanji, chọn cách đọc đúng. Cẩn thận âm dài, っ và âm đục.")}
            >
              📝 <span lang="ja">漢字読み</span> · chọn cách đọc
            </button>
            <button
              className="k-btn k-btn--soft"
              disabled={!list.length}
              onClick={() => startQuiz("kanji-n5-write", "kwh:", "N5 · 表記: chọn chữ Kanji", "Nhìn hiragana, chọn chữ Kanji đúng. Các chữ sai thường chỉ khác một nét.")}
            >
              ✍️ <span lang="ja">表記</span> · chọn chữ Kanji
            </button>
          </>
        )}
        {/* Ở chính bộ "Đã đánh dấu" thì nút Học bên cạnh đã làm việc này. */}
        {!onlyMarked && (
          <button
            className="k-btn k-btn--mark"
            disabled={!markedWords.length}
            title="Học flashcard những từ bạn đã đánh dấu, ở mọi chủ đề"
            onClick={() => onStudy(
              orderForStudy(markedWords, "kanji", wordId).map(kanjiWordCard),
              `Từ Kanji đã đánh dấu (${markedWords.length})`,
              "Nhìn mặt chữ, tự nhớ cách đọc và nghĩa rồi mới lật thẻ.",
            )}
          >
            ★ Học từ đã đánh dấu ({markedWords.length})
          </button>
        )}
        <button
          className="k-btn k-btn--soft"
          disabled={!list.length}
          onClick={() => {
            const next = new Set(marked);
            list.forEach((w) => (allMarked ? next.delete(w.id) : next.add(w.id)));
            saveMarked(next);
          }}
        >
          {allMarked ? "☆ Bỏ đánh dấu cả danh sách" : "★ Đánh dấu cả danh sách"}
        </button>
        <button className="k-btn k-btn--soft" aria-pressed={hidden} onClick={toggleHidden}>
          {hidden ? "👁 Hiện cách đọc và nghĩa" : "🙈 Che cách đọc và nghĩa"}
        </button>
        <span className="kw-stats">
          {list.length} từ · {stats.mastered} thuộc · {stats.learning} đang học
          {stats.due > 0 && ` · ${stats.due} tới hạn`}
        </span>
      </div>

      {list.length === 0 && (
        <div className="empty-state">
          <div className="empty-state__icon">🈳</div>
          <p className="empty-state__text">
            {onlyMarked ? "Chưa đánh dấu từ nào. Bấm ☆ trên một từ để thêm vào đây." : "Không tìm thấy từ nào."}
          </p>
        </div>
      )}

      {groups.map((g) => {
        if (!g.words.length) return null;
        return (
          <section key={g.id} className="kw-group" style={{ "--c": g.color }}>
            <h3 className="kw-group__title">
              {g.title} <span>{g.hint ? `${g.hint} · ` : ""}{g.words.length} từ</span>
            </h3>
            <div className="kw-grid">
              {g.words.map((w) => {
                const status = getStatus(getCard("kanji", w.id));
                const covered = hidden && !shown.has(w.id);
                return (
                  <article key={w.id} className={`kw-card kw-card--${status}`}>
                    <div className="kw-card__head">
                      <span className="kw-card__word" lang="ja">{w.word}</span>
                      {w.note && <span className="kw-card__flag" title="Dễ đọc nhầm">⚠️</span>}
                      {!covered && <SpeakButton text={w.reading} size="sm" />}
                      <button
                        className={`kw-card__mark ${marked.has(w.id) ? "is-on" : ""}`}
                        aria-pressed={marked.has(w.id)}
                        aria-label={marked.has(w.id) ? `Bỏ đánh dấu ${w.word}` : `Đánh dấu ${w.word}`}
                        title={marked.has(w.id) ? "Bỏ đánh dấu" : "Đánh dấu để học flashcard"}
                        onClick={() => toggleMark(w.id)}
                      >
                        {marked.has(w.id) ? "★" : "☆"}
                      </button>
                    </div>
                    {covered ? (
                      <button
                        className="kw-card__show"
                        aria-label={`Hiện cách đọc và nghĩa của ${w.word}`}
                        onClick={() => setShown((prev) => new Set(prev).add(w.id))}
                      >
                        Hiện đáp án
                      </button>
                    ) : (
                      <>
                        <div className="kw-card__reading" lang="ja">{w.reading}</div>
                        <div className="kw-card__meaning">{w.meaning}</div>
                        {w.hanviet && <div className="kw-card__hv">Hán Việt: {w.hanviet}</div>}
                        {w.note && <div className="kw-card__note">⚠️ {w.note}</div>}
                        {w.example && (
                          <div className="kw-card__ex">
                            <span lang="ja">{w.example.jp}</span>
                            <span>{w.example.vn}</span>
                          </div>
                        )}
                        {w.kanji.length > 0 && (
                          <div className="kw-card__chars">
                            {w.kanji.map((k) => (
                              <button
                                key={k.id}
                                onClick={() => onOpenKanji(k.id)}
                                title={`Mở chữ ${k.char} — ${k.meaning}`}
                              >
                                <span lang="ja">{k.char}</span> {k.hanviet}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
