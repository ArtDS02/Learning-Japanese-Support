// Từ Kanji theo chủ đề (data/kanji-words.json): 14 chủ đề × 3 mức thông dụng → nâng cao.
//
// Tách khỏi lib/session.js vì file đó chạy ngay khi mở app; bộ từ này (~95KB) chỉ
// cần ở tab Kanji, Tiến độ và quizgen — cả ba đều nạp lười.
//
// Thẻ SRS nằm chung deck "kanji" với tiền tố `kw:` (giống read:/conf: của quizgen),
// nên thẻ tới hạn tự vào phiên "Học hôm nay" qua lib/sessionExtra.js.

import data from "../data/kanji-words.json";
import kanjiData from "../data/kanji.json";
import vocabData from "../data/vocabulary.json";

export const wordLevels = data.levels;
export const wordTopics = data.topics;

const topicById = new Map(data.topics.map((t) => [t.id, t]));
const levelById = new Map(data.levels.map((l) => [l.id, l]));
const kanjiByChar = new Map(kanjiData.kanji.map((k) => [k.char, k]));

// Câu ví dụ mượn từ bộ từ vựng, CHỈ lấy câu viết từ đó bằng Kanji (nhiều câu viết
// toàn kana, đọc không giúp nhớ mặt chữ). Ưu tiên câu của chính từ đó; không có thì
// tìm câu khác chứa nguyên từ, không dính chữ bên cạnh (人 ≠ ベトナム人, 大学 ≠ 大学生).
const vocab = vocabData.categories.flatMap((c) => c.words).filter((w) => w.example);
const ownExample = new Map(vocab.map((w) => [`${w.kanji}|${w.japanese}`, w.example]));
const JOINS = /[一-鿿々ァ-ヶー0-9０-９]/;
// Danh từ một chữ phải đi liền trợ từ / dấu câu: 歌 ≠ 歌います, 朝 ≠ 朝ご飯, 兄 ≠ 兄さん.
const AFTER_SOLO = /[をにはがでとのもへや、。]/;

function standsAlone(text, word) {
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    const next = text[i + word.length] || "";
    const nextOk = word.length === 1 ? AFTER_SOLO.test(next) : !JOINS.test(next);
    if (nextOk && !JOINS.test(text[i - 1] || "")) return true;
  }
  return false;
}

function exampleFor({ word, reading }) {
  const own = ownExample.get(`${word}|${reading}`);
  // Động từ / tính từ trong câu đã chia đuôi → chỉ cần khớp phần đầu tới hết Kanji.
  const stem = word.match(/^.*[一-鿿々]/)[0];
  if (own && (stem === word ? standsAlone(own.jp, word) : own.jp.includes(stem))) return own;
  return vocab.find((w) => standsAlone(w.example.jp, word))?.example || null;
}

export const kanjiWords = data.words.map((w) => ({
  ...w,
  id: `kw:${w.word}`,
  // Chỉ gồm những chữ có trong bộ N5 + N4 của app.
  kanji: [...new Set(w.word)].map((ch) => kanjiByChar.get(ch)).filter(Boolean),
  example: exampleFor(w),
}));

const wordById = new Map(kanjiWords.map((w) => [w.id, w]));

export const kanjiWordById = (id) => wordById.get(String(id)) || null;

/** Các từ có chứa một chữ, đã xếp từ thông dụng đến nâng cao. */
export function wordsWithKanji(char) {
  const rank = (w) => data.levels.findIndex((l) => l.id === w.level);
  return kanjiWords.filter((w) => w.word.includes(char)).sort((a, b) => rank(a) - rank(b));
}

/** Thẻ lật: mặt trước CHỈ có mặt chữ Kanji, để phải tự nhớ cách đọc và nghĩa. */
export function kanjiWordCard(w) {
  const topic = topicById.get(w.topic);
  return {
    deck: "kanji",
    id: w.id,
    kind: "flash",
    tab: "kanji",
    front: w.word,
    frontSub: "Đọc là gì? Nghĩa là gì?",
    back: w.reading,
    backSub: w.hanviet ? `${w.meaning} · Hán Việt: ${w.hanviet}` : w.meaning,
    extra: [
      ...(w.note ? [`⚠️ ${w.note}`] : []),
      ...w.kanji.map((k) => `${k.char} (${k.hanviet}): ${k.mnemonic}`),
    ],
    example: w.example,
    speak: null, // nghe trước khi lật là lộ đáp án
    speakBack: w.reading,
    tag: `${topic.icon} ${topic.label} · ${levelById.get(w.level).label}`,
    color: topic.color,
    noteKind: "kanji",
  };
}
