import { getStats, orderForStudy } from "../lib/srs";
import { lookalikeGroups } from "../lib/kanjiLookalikes";
import { buildQuiz } from "../lib/quizgen";
import { useDataVersion } from "../lib/useDataVersion";
import SpeakButton from "./common/SpeakButton";

const QUIZ_SET = "kanji-lookalike";
const QUIZ_SIZE = 20;

/** Các nhóm chữ trông giống nhau, mỗi chữ kèm nghĩa, điểm khác biệt và một từ ví dụ. */
export default function KanjiLookalikes({ onStudy, onOpenKanji }) {
  useDataVersion();
  const quiz = buildQuiz(QUIZ_SET);
  const stats = getStats("kanji", quiz.map((q) => q.id));

  const start = (items, label) => {
    const ordered = orderForStudy(items, "kanji", (q) => q.id).slice(0, QUIZ_SIZE);
    if (ordered.length) {
      onStudy(ordered, label, "Chọn đúng chữ còn thiếu trong từ. Đọc cách đọc và nghĩa để biết từ nào.");
    }
  };

  return (
    <div className="kl">
      <p className="kw-intro">
        {lookalikeGroups.length} nhóm chữ hay bị nhầm vì trông gần giống nhau. Mỗi nhóm có một mẹo
        chung và điểm khác biệt của từng chữ. Bấm vào chữ để xem nét viết và các từ có chữ đó.
      </p>

      <div className="k-toolbar">
        <button
          className="k-btn k-btn--primary"
          onClick={() => start(quiz, "Phân biệt chữ dễ nhầm")}
        >
          🎯 Luyện phân biệt ({Math.min(QUIZ_SIZE, quiz.length)} câu)
        </button>
        <span className="kw-stats">
          {quiz.length} câu · {stats.mastered} thuộc · {stats.learning} đang học
          {stats.due > 0 && ` · ${stats.due} tới hạn`}
        </span>
      </div>

      <div className="kl-grid">
        {lookalikeGroups.map((g) => (
          <section key={g.id} className="kl-group">
            <header className="kl-group__head">
              <h3 className="kl-group__chars" lang="ja">{[...g.chars].join("・")}</h3>
              <button
                className="k-btn k-btn--soft kl-group__quiz"
                onClick={() => start(quiz.filter((q) => q.group === g.id), `Phân biệt ${[...g.chars].join("・")}`)}
              >
                Luyện nhóm này
              </button>
            </header>
            <p className="kl-group__tip">💡 {g.tip}</p>

            {g.items.map(({ kanji, note, example }) => (
              <div key={kanji.id} className="kl-row">
                <button
                  className="kl-row__char"
                  lang="ja"
                  onClick={() => onOpenKanji(kanji.id)}
                  title={`Mở chữ ${kanji.char}`}
                >
                  {kanji.char}
                </button>
                <div className="kl-row__body">
                  <div className="kl-row__mean">
                    <strong>{kanji.hanviet}</strong> · {kanji.meaning}
                  </div>
                  <div className="kl-row__note">{note}</div>
                  {example && (
                    <div className="kl-row__ex">
                      <span lang="ja">{example.word}</span> ({example.reading}) — {example.meaning}
                      <SpeakButton text={example.reading} size="sm" />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
