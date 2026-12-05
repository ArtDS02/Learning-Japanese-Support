// Nhóm kanji trông giống nhau + cách phân biệt (data/kanji-lookalikes.json).
//
// lib/kanjiSimilar.js tự tìm chữ giống nhau theo thành phần chung nhưng không biết
// GIẢI THÍCH, và bỏ sót các cặp không chung thành phần (人/入, 日/目). Bộ này do
// người soạn: mỗi nhóm có mẹo chung và ghi chú cho từng chữ. Nghĩa, âm Hán Việt và
// ví dụ lấy thẳng từ kanji.json để không có hai nguồn lệch nhau.

import data from "../data/kanji-lookalikes.json";
import kanjiData from "../data/kanji.json";

const byChar = new Map(kanjiData.kanji.map((k) => [k.char, k]));

/** Từ ví dụ chứa đúng một lần chữ này và không chứa chữ nào khác trong nhóm. */
function exampleOf(k, chars) {
  return (
    k.examples.find(
      (e) => [...e.word].filter((c) => c === k.char).length === 1
        && ![...chars].some((o) => o !== k.char && e.word.includes(o)),
    ) || null
  );
}

export const lookalikeGroups = data.groups.map((g) => ({
  ...g,
  items: [...g.chars].map((c) => {
    const kanji = byChar.get(c);
    return { kanji, note: g.notes[c], example: exampleOf(kanji, g.chars) };
  }),
}));

/** Các nhóm có chứa một chữ (一 chữ có thể nằm ở nhiều nhóm: 木, 都). */
export const groupsWithKanji = (char) => lookalikeGroups.filter((g) => g.chars.includes(char));
