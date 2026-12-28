// Original pilot additions. Existing Pack 1 is read-only; IDs remain stable.
import fs from "node:fs";
import { validateContextPack } from "../context.mjs";
const pack = JSON.parse(
  fs.readFileSync(new URL("../data/context-pack-1.json", import.meta.url)),
);
const lex = {};
for (const p of pack.patterns)
  for (const q of p.questions)
    for (const w of [...q.words, ...q.followUp.words])
      if (!w.blank && !w.punctuation) lex[w.text] = w;
const entries = [
  ["この", "この", "kono", "this (before a noun)"],
  ["その", "その", "sono", "that (before a noun)"],
  ["あの", "あの", "ano", "that over there (before a noun)"],
  ["これ", "これ", "kore", "this thing"],
  ["あれ", "あれ", "are", "that thing over there"],
  ["ここ", "ここ", "koko", "here"],
  ["あそこ", "あそこ", "asoko", "over there"],
  ["私", "わたし", "watashi", "I; me"],
  ["友だち", "ともだち", "tomodachi", "friend"],
  ["先生", "せんせい", "sensei", "teacher"],
  ["人", "ひと", "hito", "person"],
  ["本", "ほん", "hon", "book"],
  ["日本語", "にほんご", "nihongo", "Japanese language"],
  ["英語", "えいご", "eigo", "English language"],
  ["川", "かわ", "kawa", "river"],
  ["長い", "ながい", "nagai", "long"],
  ["新しい", "あたらしい", "atarashii", "new"],
  ["駅", "えき", "eki", "station"],
  ["入り口", "いりぐち", "iriguchi", "entrance"],
  ["ホテル", "ホテル", "hoteru", "hotel"],
  ["部屋", "へや", "heya", "room"],
  ["二階", "にかい", "nikai", "second floor"],
  ["一階", "いっかい", "ikkai", "first floor"],
  ["店", "みせ", "mise", "shop"],
  ["近く", "ちかく", "chikaku", "vicinity; nearby"],
  ["山", "やま", "yama", "mountain"],
  ["上", "うえ", "ue", "above; top"],
  ["中", "なか", "naka", "inside"],
  ["箱", "はこ", "hako", "box"],
  ["机", "つくえ", "tsukue", "desk"],
  ["テレビ", "テレビ", "terebi", "television"],
  ["時計", "とけい", "tokei", "clock"],
  ["大きい", "おおきい", "ookii", "big"],
  ["木", "き", "ki", "tree"],
  ["白い", "しろい", "shiroi", "white"],
  ["橋", "はし", "hashi", "bridge"],
  ["かばん", "かばん", "kaban", "bag"],
  ["水", "みず", "mizu", "water"],
  ["町", "まち", "machi", "town"],
  ["三つ", "みっつ", "mittsu", "three things"],
  ["一つ", "ひとつ", "hitotsu", "one thing"],
  ["は", "わ", "wa", "topic marker"],
  ["の", "の", "no", "noun-linking particle"],
  ["に", "に", "ni", "location marker"],
  ["が", "が", "ga", "subject marker"],
  ["です", "です", "desu", "polite ending"],
  ["あります", "あります", "arimasu", "exists (inanimate)"],
];
for (const [text, kana, romaji, meaning] of entries)
  lex[text] = { text, kana, romaji, meaning };
function words(s) {
  return s.split("|").map((text) =>
    text === "（　）"
      ? { text, blank: true }
      : text === "。"
        ? { text, punctuation: true }
        : (lex[text] ??
          (() => {
            throw Error(text);
          })()),
  );
}
function question(
  id,
  kind,
  seg,
  correct,
  distractors,
  explanation,
  key,
  english,
) {
  const w = words(seg);
  const texts = [...distractors];
  texts.splice("ABC".indexOf(key), 0, correct);
  return {
    id,
    kind,
    prompt:
      kind === "cloze"
        ? "Choose the missing part."
        : "What does this sentence mean?",
    japanese: w.map((t) => t.text).join(""),
    words: w,
    correctChoice: key,
    choices: texts.map((text, i) => ({
      id: "ABC"[i],
      text,
      explanation:
        ("ABC"[i] === key ? "That’s right. " : "Not quite. ") + explanation,
    })),
    ...(kind === "cloze" ? { targetMeaning: english } : {}),
  };
}
// Each pair: kind, primary sentence/correct/distractors/explanation/translation,
// then a genuinely different follow-up with the same target distinction.
const specs = [
  [
    [
      "comprehension",
      [
        "この|川|は|長い|川|です|。",
        "This river is a long river.",
        ["This river is a new river.", "This mountain is a long mountain."],
        "この川 is this river, and 長い川 describes it as a long river.",
      ],
      [
        "その|本|は|新しい|本|です|。",
        "That book is a new book.",
        ["That book is a long book.", "This book is an old book."],
        "その本 is that book; 新しい本 means a new book.",
      ],
    ],
    [
      "cloze",
      [
        "ここ|（　）|駅|の|入り口|です|。",
        "は",
        ["を", "に"],
        "は marks ここ as the topic; 駅の入り口です identifies what is here.",
        "This is the station entrance.",
      ],
      [
        "あそこ|（　）|ホテル|です|。",
        "は",
        ["を", "に"],
        "は marks あそこ as the topic; ホテルです identifies the place.",
        "Over there is a hotel.",
      ],
    ],
    [
      "comprehension",
      [
        "あの|人|は|先生|です|。",
        "That person over there is a teacher.",
        ["That person over there is a friend.", "That teacher is over there."],
        "あの人 is the topic; 先生です identifies that person as a teacher.",
      ],
      [
        "この|人|は|私|の|友だち|です|。",
        "This person is my friend.",
        ["This person is my teacher.", "That person is my friend."],
        "この人 means this person, and 私の友だち means my friend.",
      ],
    ],
    [
      "cloze",
      [
        "私|の|部屋|は|二階|（　）|。",
        "です",
        ["ます", "を"],
        "です completes a polite statement with 二階; ます needs a verb stem.",
        "My room is on the second floor.",
      ],
      [
        "この|本|は|日本語|の|本|（　）|。",
        "です",
        ["ます", "を"],
        "です completes the noun predicate 日本語の本.",
        "This book is a Japanese-language book.",
      ],
    ],
  ],
  [
    [
      "comprehension",
      [
        "日本語|の|本|は|これ|です|。",
        "This is the Japanese-language book.",
        [
          "This is the English-language book.",
          "That is the Japanese-language book.",
        ],
        "日本語 modifies 本: the item is a book in Japanese. これ means this.",
      ],
      [
        "英語|の|先生|は|あの|人|です|。",
        "That person is the English teacher.",
        [
          "That person is the Japanese teacher.",
          "That teacher is an English book.",
        ],
        "英語の先生 is a teacher of English; あの人 identifies the person.",
      ],
    ],
    [
      "cloze",
      [
        "山|（　）|上|に|店|が|あります|。",
        "の",
        ["を", "で"],
        "の joins 山 and 上 to describe the location: the top of the mountain.",
        "There is a shop on top of the mountain.",
      ],
      [
        "箱|（　）|中|に|本|が|あります|。",
        "の",
        ["を", "で"],
        "の joins 箱 and 中: the inside of the box.",
        "There is a book inside the box.",
      ],
    ],
    [
      "comprehension",
      [
        "これ|は|私|の|友だち|の|本|です|。",
        "This is my friend’s book.",
        ["This is my book about friends.", "This is my teacher’s book."],
        "私の友だち is my friend; the final 本 is the book belonging to that friend.",
      ],
      [
        "あれ|は|駅|の|近く|の|店|です|。",
        "That is the shop near the station.",
        [
          "That is the station near the shop.",
          "That is the hotel near the station.",
        ],
        "The final noun 店 is the shop; 駅の近く describes its location.",
      ],
    ],
    [
      "cloze",
      [
        "この|ホテル|（　）|一階|は|店|です|。",
        "の",
        ["を", "で"],
        "の links the hotel to its first floor.",
        "The first floor of this hotel is a shop.",
      ],
      [
        "私|の|部屋|（　）|入り口|は|ここ|です|。",
        "の",
        ["を", "で"],
        "の links 部屋 to 入り口: the entrance to the room.",
        "The entrance to my room is here.",
      ],
    ],
  ],
  [
    [
      "cloze",
      [
        "部屋|（　）|新しい|テレビ|が|あります|。",
        "に",
        ["で", "を"],
        "に marks where the television exists; で marks the location of an action.",
        "There is a new television in the room.",
      ],
      [
        "箱|の|中|（　）|時計|が|あります|。",
        "に",
        ["で", "を"],
        "に marks the location where the clock exists.",
        "There is a clock inside the box.",
      ],
    ],
    [
      "comprehension",
      [
        "駅|の|近く|に|大きい|木|が|あります|。",
        "There is a big tree near the station.",
        [
          "There is a big tree near the hotel.",
          "There is a new clock near the station.",
        ],
        "駅の近くに gives the location; 大きい木 is the thing that exists there.",
      ],
      [
        "川|の|近く|に|白い|橋|が|あります|。",
        "There is a white bridge near the river.",
        [
          "There is a white bridge near the mountain.",
          "There is a big tree near the river.",
        ],
        "川の近くに means near the river; 白い橋 means a white bridge.",
      ],
    ],
    [
      "cloze",
      [
        "机|の|上|に|本|（　）|あります|。",
        "が",
        ["を", "に"],
        "が marks 本 as the thing that exists; 机の上に already gives the location.",
        "There is a book on the desk.",
      ],
      [
        "かばん|の|中|に|水|（　）|あります|。",
        "が",
        ["を", "に"],
        "が marks 水 as what exists in the bag.",
        "There is water in the bag.",
      ],
    ],
    [
      "comprehension",
      [
        "一階|に|店|が|三つ|あります|。",
        "There are three shops on the first floor.",
        [
          "There is one shop on the first floor.",
          "There are three shops on the second floor.",
        ],
        "一階に gives the first-floor location; 三つ counts three shops.",
      ],
      [
        "この|町|に|山|が|一つ|あります|。",
        "There is one mountain in this town.",
        [
          "There are three mountains in this town.",
          "There is one mountain in that town.",
        ],
        "この町 means this town; 一つ counts one mountain.",
      ],
    ],
  ],
];
const keys = [
  ["A", "A", "B", "C"],
  ["A", "B", "B", "C"],
  ["A", "B", "C", "C"],
];
const followKeys = [
  ["A", "B", "C", "C"],
  ["A", "A", "B", "C"],
  ["A", "B", "B", "C"],
];
pack.patterns.forEach((p, pi) =>
  specs[pi].forEach(([kind, a, b], i) => {
    const slug = p.id.slice(8),
      n = i + 3,
      q = question(
        `question:${slug}-${n}`,
        kind,
        ...a.slice(0, 4),
        keys[pi][i],
        a[4],
      );
    const fu = question(
      `followup:${slug}-${n}`,
      kind,
      ...b.slice(0, 4),
      followKeys[pi][i],
      b[4],
    );
    fu.workedExample = {
      japanese: fu.japanese.replace("（　）", b[1]),
      english: kind === "cloze" ? b[4] : b[1],
      breakdown: b[3],
    };
    q.followUp = fu;
    q.conceptTag = `${slug}:variant-${n}`;
    p.questions.push(q);
  }),
);
pack.label = "Grammar review pilot · 3 patterns";
pack.bankVersion = 1;
validateContextPack(pack);
fs.writeFileSync(
  new URL("../data/grammar-pilot-bank.json", import.meta.url),
  JSON.stringify(pack, null, 2) + "\n",
);
console.log(
  "Built 18 primary and 18 follow-up sentences; original packs unchanged.",
);
