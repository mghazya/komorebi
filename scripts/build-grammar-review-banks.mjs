// Original review-bank additions for Beginner Packs 2–4.
// Existing data/context-pack-{2,3,4}.json files are read-only; all existing IDs remain stable.
import fs from "node:fs";
import { validateContextPack } from "../context.mjs";

const lexEntries = [
  ["この", "この", "kono", "this (before a noun)"],
  ["その", "その", "sono", "that (before a noun)"],
  ["あの", "あの", "ano", "that over there (before a noun)"],
  ["これ", "これ", "kore", "this thing"],
  ["それ", "それ", "sore", "that thing"],
  ["あれ", "あれ", "are", "that thing over there"],
  ["ここ", "ここ", "koko", "here"],
  ["そこ", "そこ", "soko", "there"],
  ["あそこ", "あそこ", "asoko", "over there"],
  ["私", "わたし", "watashi", "I; me"],
  ["友だち", "ともだち", "tomodachi", "friend"],
  ["先生", "せんせい", "sensei", "teacher"],
  ["人", "ひと", "hito", "person"],
  ["大人", "おとな", "otona", "adult"],
  ["子ども", "こども", "kodomo", "child"],
  ["女", "おんな", "onna", "woman; female"],
  ["女の人", "おんなのひと", "onna no hito", "woman"],
  ["一人", "ひとり", "hitori", "one person"],
  ["二人", "ふたり", "futari", "two people"],
  ["三人", "さんにん", "sannin", "three people"],
  ["猫", "ねこ", "neko", "cat"],
  ["犬", "いぬ", "inu", "dog"],
  ["本", "ほん", "hon", "book"],
  ["日本語", "にほんご", "nihongo", "Japanese language"],
  ["英語", "えいご", "eigo", "English language"],
  ["山", "やま", "yama", "mountain"],
  ["川", "かわ", "kawa", "river"],
  ["木", "き", "ki", "tree"],
  ["橋", "はし", "hashi", "bridge"],
  ["町", "まち", "machi", "town"],
  ["駅", "えき", "eki", "station"],
  ["入り口", "いりぐち", "iriguchi", "entrance"],
  ["出口", "でぐち", "deguchi", "exit"],
  ["ホテル", "ホテル", "hoteru", "hotel"],
  ["ビル", "ビル", "biru", "building"],
  ["部屋", "へや", "heya", "room"],
  ["へや", "へや", "heya", "room"],
  ["店", "みせ", "mise", "shop"],
  ["銀行", "ぎんこう", "ginkou", "bank"],
  ["公園", "こうえん", "kouen", "park"],
  ["図書館", "としょかん", "toshokan", "library"],
  ["一階", "いっかい", "ikkai", "first floor"],
  ["二階", "にかい", "nikai", "second floor"],
  ["近く", "ちかく", "chikaku", "nearby; vicinity"],
  ["上", "うえ", "ue", "top; above"],
  ["下", "した", "shita", "under; below"],
  ["中", "なか", "naka", "inside"],
  ["外", "そと", "soto", "outside"],
  ["箱", "はこ", "hako", "box"],
  ["机", "つくえ", "tsukue", "desk"],
  ["かばん", "かばん", "kaban", "bag"],
  ["時計", "とけい", "tokei", "clock; watch"],
  ["テレビ", "テレビ", "terebi", "television"],
  ["水", "みず", "mizu", "water"],
  ["みず", "みず", "mizu", "water"],
  ["お茶", "おちゃ", "ocha", "tea"],
  ["コーヒー", "コーヒー", "koohii", "coffee"],
  ["パン", "パン", "pan", "bread"],
  ["りんご", "りんご", "ringo", "apple"],
  ["一つ", "ひとつ", "hitotsu", "one thing"],
  ["二つ", "ふたつ", "futatsu", "two things"],
  ["三つ", "みっつ", "mittsu", "three things"],
  ["大きい", "おおきい", "ookii", "big"],
  ["小さい", "ちいさい", "chiisai", "small"],
  ["長い", "ながい", "nagai", "long"],
  ["新しい", "あたらしい", "atarashii", "new"],
  ["白い", "しろい", "shiroi", "white"],
  ["昨日", "きのう", "kinou", "yesterday"],
  ["きのう", "きのう", "kinou", "yesterday"],
  ["今日", "きょう", "kyou", "today"],
  ["休み", "やすみ", "yasumi", "day off; holiday"],
  ["雨", "あめ", "ame", "rain"],
  ["晴れ", "はれ", "hare", "sunny weather"],
  ["火曜日", "かようび", "kayoubi", "Tuesday"],
  ["日曜日", "にちようび", "nichiyoubi", "Sunday"],
  ["学生", "がくせい", "gakusei", "student"],
  ["会社", "かいしゃ", "kaisha", "company; office"],
  ["は", "わ", "wa", "topic marker"],
  ["も", "も", "mo", "also; too"],
  ["の", "の", "no", "noun-linking particle"],
  ["に", "に", "ni", "location / destination marker"],
  ["が", "が", "ga", "subject marker"],
  ["を", "を", "o", "direct object marker"],
  ["と", "と", "to", "and (connecting nouns)"],
  ["か", "か", "ka", "question particle"],
  ["です", "です", "desu", "polite copula"],
  ["でした", "でした", "deshita", "polite past copula (was / were)"],
  ["あります", "あります", "arimasu", "exists (inanimate)"],
  ["います", "います", "imasu", "exists (living being)"],
  ["下さい", "ください", "kudasai", "please give me"],
  ["入ります", "はいります", "hairimasu", "enter (polite)"],
  ["入りません", "はいりません", "hairimasen", "do not enter (polite)"],
  ["上げます", "あげます", "agemasu", "raise; lift (polite)"],
  ["上げません", "あげません", "agemasen", "do not raise / lift (polite)"],
  ["下げます", "さげます", "sagemasu", "lower (polite)"],
  ["下げません", "さげません", "sagemasen", "do not lower (polite)"],
];

const SUBJECT_LINKS = {
  山: "vocabulary:山",
  川: "vocabulary:川",
  人: "vocabulary:人",
  大人: "vocabulary:大人",
  女: "vocabulary:女",
  女の人: "vocabulary:人",
  一人: "vocabulary:一人",
  二人: "vocabulary:二人",
  三人: "vocabulary:三人",
  入り口: "vocabulary:入り口",
  大きい: "vocabulary:大きい",
  上: "vocabulary:上",
  下: "vocabulary:下",
  中: "vocabulary:中",
  一つ: "vocabulary:一つ",
  二つ: "vocabulary:二つ",
  三つ: "vocabulary:三つ",
  下さい: "vocabulary:下さい",
  入ります: "vocabulary:入る",
  入りません: "vocabulary:入る",
  上げます: "vocabulary:上げる",
  上げません: "vocabulary:上げる",
  下げます: "vocabulary:下げる",
  下げません: "vocabulary:下げる",
  木: "vocabulary:木",
  本: "vocabulary:本",
  水: "vocabulary:水",
  犬: "vocabulary:犬",
  小さい: "vocabulary:小さい",
  白い: "vocabulary:白い",
  火曜日: "vocabulary:火曜日",
  日曜日: "vocabulary:日曜日",
  出口: "vocabulary:出口",
  外: "vocabulary:外",
  丸い: "vocabulary:丸い",
};

const baseLex = Object.fromEntries(
  lexEntries.map(([text, kana, romaji, meaning]) => [
    text,
    { text, kana, romaji, meaning },
  ]),
);

function buildWords(seg, lex) {
  return seg.split("|").map((text) =>
    text === "（　）"
      ? { text, blank: true }
      : text === "。" || text === "、"
        ? { text, punctuation: true }
        : (lex[text] ??
          (() => {
            throw Error(`Missing lexicon entry: ${text}`);
          })()),
  );
}

function buildReading(wordList) {
  return wordList
    .map((w) => (w.blank || w.punctuation ? w.text : w.kana))
    .join("");
}

function collectSubjectIds(wordList) {
  const ids = new Set();
  for (const w of wordList) {
    if (!w.blank && !w.punctuation && SUBJECT_LINKS[w.text]) {
      ids.add(SUBJECT_LINKS[w.text]);
    }
  }
  return [...ids];
}

function buildQuestion(
  id,
  kind,
  seg,
  correct,
  distractors,
  explanation,
  key,
  english,
  lex,
) {
  const w = buildWords(seg, lex);
  const texts = [...distractors];
  texts.splice("ABC".indexOf(key), 0, correct);
  const japanese = w.map((t) => t.text).join("");
  const reading = buildReading(w);
  const subjectIds = collectSubjectIds(w);
  return {
    id,
    kind,
    prompt:
      kind === "cloze"
        ? "Choose the missing part."
        : "What does this sentence mean?",
    japanese,
    reading,
    words: w,
    ...(subjectIds.length ? { subjectIds } : {}),
    correctChoice: key,
    choices: texts.map((text, i) => ({
      id: "ABC"[i],
      text,
      lang: kind === "cloze" ? "ja" : "en",
      explanation:
        ("ABC"[i] === key ? "That’s right. " : "Not quite. ") + explanation,
    })),
    ...(kind === "cloze" ? { targetMeaning: english } : {}),
  };
}

// Each pack has 3 patterns; each pattern adds 4 pairs (2 comprehension + 2 cloze)
// so every pattern reaches 6 primary (3 comprehension, 3 cloze) + 6 follow-up,
// with balanced 2 A / 2 B / 2 C keys in both primary and follow-up.
const PACK_SPECS = {
  2: {
    label: "Grammar review bank · Pack 2 · 3 patterns",
    outFile: "../data/grammar-review-bank-2.json",
    // Existing keys in Pack 2:
    // ka-question:  primary [A, B] -> add [A, B, C, C] | follow [C, A] -> add [A, B, B, C]
    // mo-also:      primary [C, B] -> add [A, A, B, C] | follow [B, A] -> add [A, B, C, C]
    // wo-kudasai:   primary [C, A] -> add [A, B, B, C] | follow [B, C] -> add [A, A, B, C]
    keys: [
      ["A", "B", "C", "C"],
      ["A", "A", "B", "C"],
      ["A", "B", "B", "C"],
    ],
    followKeys: [
      ["A", "B", "B", "C"],
      ["A", "B", "C", "C"],
      ["A", "A", "B", "C"],
    ],
    specs: [
      // Pattern 1: grammar:ka-question
      [
        [
          "comprehension",
          [
            "これ|は|日本語|の|本|です|か|。",
            "Is this a Japanese-language book?",
            [
              "This is a Japanese-language book.",
              "Is that an English-language book?",
            ],
            "Sentence-final か turns これは日本語の本です into a polite yes/no question about this book.",
          ],
          [
            "それ|は|先生|の|時計|です|か|。",
            "Is that the teacher’s watch?",
            [
              "That is the teacher’s watch.",
              "Is this my friend’s watch?",
            ],
            "それは先生の時計です states ownership; adding か at the end asks “Is that the teacher’s watch?”",
          ],
        ],
        [
          "cloze",
          [
            "あそこ|は|銀行|です|（　）|。",
            "か",
            ["の", "と"],
            "か at the end of です turns the statement into a polite question (“Is over there a bank?”).",
            "Is over there a bank?",
          ],
          [
            "この|店|は|新しい|です|（　）|。",
            "か",
            ["を", "に"],
            "Adding か after です asks “Is this shop new?” without changing word order.",
            "Is this shop new?",
          ],
        ],
        [
          "comprehension",
          [
            "あの|ビル|は|ホテル|です|か|。",
            "Is that building over there a hotel?",
            [
              "That building over there is a hotel.",
              "Is this building a library?",
            ],
            "あのビルはホテルです identifies the building; か makes it a yes/no question.",
          ],
          [
            "ここ|は|図書館|の|出口|です|か|。",
            "Is this the library exit?",
            [
              "This is the library exit.",
              "Is this the station entrance?",
            ],
            "図書館の出口 means “the library exit,” and ですか asks whether ここ (“here”) is it.",
          ],
        ],
        [
          "cloze",
          [
            "この|川|は|長い|です|（　）|。",
            "か",
            ["も", "が"],
            "Place か at the very end after です to ask “Is this river long?”",
            "Is this river long?",
          ],
          [
            "あの|人|は|友だち|です|（　）|。",
            "か",
            ["の", "を"],
            "です + か forms a polite question: “Is that person over there your friend?”",
            "Is that person over there your friend?",
          ],
        ],
      ],
      // Pattern 2: grammar:mo-also
      [
        [
          "comprehension",
          [
            "私|の|友だち|も|学生|です|。",
            "My friend is also a student.",
            [
              "My friend is not a student.",
              "My teacher is also a student.",
            ],
            "も replaces は after 私の友だち to add “also / too”: my friend is a student as well.",
          ],
          [
            "あの|先生|も|日本語|の|先生|です|。",
            "That teacher is also a Japanese teacher.",
            [
              "That teacher is an English teacher.",
              "This student is also a Japanese teacher.",
            ],
            "あの先生も marks “that teacher too,” sharing the description 日本語の先生です.",
          ],
        ],
        [
          "cloze",
          [
            "この|部屋|（　）|新しい|です|。",
            "も",
            ["を", "か"],
            "Use も instead of は to say “This room is also new.”",
            "This room is also new.",
          ],
          [
            "あの|橋|（　）|白い|です|。",
            "も",
            ["に", "の"],
            "も marks あの橋 as sharing the same quality (“That bridge is also white”).",
            "That bridge is also white.",
          ],
        ],
        [
          "comprehension",
          [
            "二階|も|ホテル|の|部屋|です|。",
            "The second floor is also hotel rooms.",
            [
              "The first floor is also a shop.",
              "The second floor is the station entrance.",
            ],
            "二階も means “the second floor too”; ホテルの部屋です describes what is there.",
          ],
          [
            "あそこ|も|公園|の|入り口|です|。",
            "Over there is also an entrance to the park.",
            [
              "Here is the exit of the park.",
              "Over there is a bank.",
            ],
            "あそこも means “over there too,” sharing the same role as another park entrance.",
          ],
        ],
        [
          "cloze",
          [
            "この|かばん|（　）|私|の|です|。",
            "も",
            ["が", "を"],
            "も replaces は to show that this bag also belongs to the speaker.",
            "This bag is also mine.",
          ],
          [
            "その|本|（　）|日本語|の|本|です|。",
            "も",
            ["と", "か"],
            "も marks その本 as another Japanese-language book (“That book is also a Japanese book”).",
            "That book is also a Japanese-language book.",
          ],
        ],
      ],
      // Pattern 3: grammar:wo-kudasai
      [
        [
          "comprehension",
          [
            "コーヒー|を|二つ|下さい|。",
            "Please give me two coffees.",
            [
              "Please give me one tea.",
              "There are two coffees here.",
            ],
            "コーヒーを二つ下さい combines the item (コーヒー), object marker を, counter 二つ, and polite request 下さい.",
          ],
          [
            "白い|パン|を|一つ|下さい|。",
            "Please give me one white bread.",
            [
              "Please give me three apples.",
              "This white bread is new.",
            ],
            "白いパンを一つ下さい politely requests one loaf/piece of white bread.",
          ],
        ],
        [
          "cloze",
          [
            "お茶|（　）|一つ|下さい|。",
            "を",
            ["に", "は"],
            "を marks お茶 as the item you are requesting with 下さい.",
            "Please give me one tea.",
          ],
          [
            "その|時計|（　）|下さい|。",
            "を",
            ["で", "か"],
            "Use を before 下さい to mark その時計 (“that watch”) as what you are asking for.",
            "Please give me that watch.",
          ],
        ],
        [
          "comprehension",
          [
            "新しい|本|を|三つ|下さい|。",
            "Please give me three new books.",
            [
              "Please give me two new bags.",
              "Is there a new book?",
            ],
            "新しい本を三つ下さい asks for three new books using を + counter + 下さい.",
          ],
          [
            "小さい|箱|を|二つ|下さい|。",
            "Please give me two small boxes.",
            [
              "Please give me one big box.",
              "There are two small boxes in the room.",
            ],
            "小さい箱を二つ下さい politely asks for two small boxes.",
          ],
        ],
        [
          "cloze",
          [
            "水|を|二つ|（　）|。",
            "下さい",
            ["います", "です"],
            "下さい completes the polite request “Please give me two waters.”",
            "Please give me two waters.",
          ],
          [
            "パン|を|三つ|（　）|。",
            "下さい",
            ["あります", "でした"],
            "Use 下さい after パンを三つ to politely request three breads.",
            "Please give me three breads.",
          ],
        ],
      ],
    ],
  },
  3: {
    label: "Grammar review bank · Pack 3 · 3 patterns",
    outFile: "../data/grammar-review-bank-3.json",
    // Existing keys in Pack 3:
    // ni-ga-imasu:  primary [A, C] -> add [A, B, B, C] | follow [B, A] -> add [A, B, C, C]
    // to-and:       primary [B, A] -> add [A, B, C, C] | follow [C, B] -> add [A, A, B, C]
    // deshita-past: primary [B, C] -> add [A, A, B, C] | follow [C, A] -> add [A, B, B, C]
    keys: [
      ["A", "B", "B", "C"],
      ["A", "B", "C", "C"],
      ["A", "A", "B", "C"],
    ],
    followKeys: [
      ["A", "B", "C", "C"],
      ["A", "A", "B", "C"],
      ["A", "B", "B", "C"],
    ],
    specs: [
      // Pattern 1: grammar:ni-ga-imasu
      [
        [
          "comprehension",
          [
            "公園|に|犬|が|います|。",
            "There is a dog in the park.",
            [
              "There is a cat in the shop.",
              "There is a tree in the park.",
            ],
            "犬 (dog) is a living animal, so 公園に犬がいます means “There is a dog in the park.”",
          ],
          [
            "木|の|下|に|猫|が|います|。",
            "There is a cat under the tree.",
            [
              "There is a dog on top of the box.",
              "There is a clock under the tree.",
            ],
            "木の下に gives the location (“under the tree”), and 猫がいます states that a cat is there.",
          ],
        ],
        [
          "cloze",
          [
            "図書館|に|先生|が|一人|（　）|。",
            "います",
            ["あります", "です"],
            "先生 (teacher) is a living person, so use います rather than あります.",
            "There is one teacher in the library.",
          ],
          [
            "店|の|外|に|子ども|が|二人|（　）|。",
            "います",
            ["あります", "下さい"],
            "子ども (children) are living people, so います is required.",
            "There are two children outside the shop.",
          ],
        ],
        [
          "comprehension",
          [
            "二階|に|学生|が|三人|います|。",
            "There are three students on the second floor.",
            [
              "There is one teacher on the first floor.",
              "There are three books on the second floor.",
            ],
            "二階に marks the location, 学生が三人 names three students, and います indicates they are there.",
          ],
          [
            "川|の|近く|に|友だち|が|二人|います|。",
            "There are two friends near the river.",
            [
              "There are two bridges near the river.",
              "There is one friend at the station.",
            ],
            "川の近くに means “near the river,” and 友だちが二人います means two friends are there.",
          ],
        ],
        [
          "cloze",
          [
            "部屋|の|中|に|猫|（　）|います|。",
            "が",
            ["を", "の"],
            "が marks 猫 as the living subject that exists in the room.",
            "There is a cat inside the room.",
          ],
          [
            "銀行|の|入り口|（　）|人|が|一人|います|。",
            "に",
            ["を", "か"],
            "に marks the location (銀行の入り口) where the person is standing/present.",
            "There is one person at the bank entrance.",
          ],
        ],
      ],
      // Pattern 2: grammar:to-and
      [
        [
          "comprehension",
          [
            "かばん|の|中|に|本|と|時計|が|あります|。",
            "There is a book and a watch inside the bag.",
            [
              "There is a watch on top of the book.",
              "There is a bag inside the box.",
            ],
            "本と時計 joins two equal nouns (“a book and a watch”) with と.",
          ],
          [
            "公園|に|犬|と|猫|が|います|。",
            "There is a dog and a cat in the park.",
            [
              "There is a dog’s cat in the park.",
              "There are two dogs in the park.",
            ],
            "犬と猫 links two nouns equally (“a dog and a cat”) inside 公園に…がいます.",
          ],
        ],
        [
          "cloze",
          [
            "お茶|（　）|パン|を|下さい|。",
            "と",
            ["の", "に"],
            "と connects two requested items together: “tea and bread.”",
            "Please give me tea and bread.",
          ],
          [
            "一階|に|店|（　）|銀行|が|あります|。",
            "と",
            ["を", "か"],
            "と joins 店 and 銀行 as two things that exist on the first floor.",
            "There is a shop and a bank on the first floor.",
          ],
        ],
        [
          "comprehension",
          [
            "入り口|に|先生|と|学生|が|います|。",
            "A teacher and a student are at the entrance.",
            [
              "The teacher’s student is at the entrance.",
              "Two students are at the exit.",
            ],
            "先生と学生 uses と to list both people at the entrance (not possession with の).",
          ],
          [
            "町|の|近く|に|大きい|木|と|白い|橋|が|あります|。",
            "There is a big tree and a white bridge near the town.",
            [
              "There is a white tree on the bridge.",
              "There is a big mountain near the town.",
            ],
            "大きい木と白い橋 joins the two landmarks with と (“and”).",
          ],
        ],
        [
          "cloze",
          [
            "机|の|上|に|水|（　）|コーヒー|が|あります|。",
            "と",
            ["が", "は"],
            "Use と to join 水 and コーヒー into a pair (“water and coffee”).",
            "There is water and coffee on the desk.",
          ],
          [
            "部屋|に|テレビ|（　）|机|が|あります|。",
            "と",
            ["を", "の"],
            "と connects テレビ and 机 as two items in the room.",
            "There is a television and a desk in the room.",
          ],
        ],
      ],
      // Pattern 3: grammar:deshita-past
      [
        [
          "comprehension",
          [
            "昨日|は|休み|でした|。",
            "Yesterday was a day off.",
            [
              "Today is a day off.",
              "Yesterday was rainy.",
            ],
            "昨日 means yesterday, 休み means day off, and でした puts the copula into the polite past.",
          ],
          [
            "昨日|は|雨|でした|。",
            "Yesterday was rain (It rained yesterday).",
            [
              "Today is sunny.",
              "Yesterday was Sunday.",
            ],
            "雨でした uses the past polite copula でした to describe yesterday’s weather.",
          ],
        ],
        [
          "cloze",
          [
            "昨日|は|日曜日|（　）|。",
            "でした",
            ["です", "います"],
            "Because 昨日 (yesterday) is in the past, use the past polite copula でした.",
            "Yesterday was Sunday.",
          ],
          [
            "昨日|は|晴れ|（　）|。",
            "でした",
            ["あります", "下さい"],
            "Use でした with 昨日 (yesterday) to state “Yesterday was sunny.”",
            "Yesterday was sunny.",
          ],
        ],
        [
          "comprehension",
          [
            "あの|人|は|私|の|先生|でした|。",
            "That person over there was my teacher.",
            [
              "That person over there is my friend.",
              "Is that person over there a teacher?",
            ],
            "でした shifts 私の先生です into the past: “was my teacher.”",
          ],
          [
            "この|ビル|は|銀行|でした|。",
            "This building was a bank.",
            [
              "This building is a hotel.",
              "There is a bank in this building.",
            ],
            "銀行でした means “was a bank,” referring to what the building used to be.",
          ],
        ],
        [
          "cloze",
          [
            "昨日|は|火曜日|（　）|。",
            "でした",
            ["です", "か"],
            "昨日 (yesterday) calls for past tense でした: “Yesterday was Tuesday.”",
            "Yesterday was Tuesday.",
          ],
          [
            "ここ|は|小さい|店|（　）|。",
            "でした",
            ["ます", "を"],
            "でした completes the polite past noun statement: “This place was a small shop.”",
            "This place was a small shop.",
          ],
        ],
      ],
    ],
  },
  4: {
    label: "Grammar review bank · Pack 4 · 3 patterns",
    outFile: "../data/grammar-review-bank-4.json",
    // Existing keys in Pack 4:
    // ni-destination: primary [B, C] -> add [A, A, B, C] | follow [A, B] -> add [A, B, C, C]
    // wo-object:      primary [A, B] -> add [A, B, C, C] | follow [C, B] -> add [A, A, B, C]
    // masu-polite:    primary [A, C] -> add [A, B, B, C] | follow [C, A] -> add [A, B, B, C]
    keys: [
      ["A", "A", "B", "C"],
      ["A", "B", "C", "C"],
      ["A", "B", "B", "C"],
    ],
    followKeys: [
      ["A", "B", "C", "C"],
      ["A", "A", "B", "C"],
      ["A", "B", "B", "C"],
    ],
    specs: [
      // Pattern 1: grammar:ni-destination (NOTE: never use へ as a distractor alongside に)
      [
        [
          "comprehension",
          [
            "先生|は|図書館|に|入ります|。",
            "The teacher enters the library.",
            [
              "The teacher is in the library.",
              "The student leaves the library.",
            ],
            "With 入ります (“enter”), 図書館に marks the library as the place the teacher goes into.",
          ],
          [
            "猫|が|箱|の|中|に|入ります|。",
            "A cat goes inside the box.",
            [
              "A cat is on top of the box.",
              "A dog enters the room.",
            ],
            "箱の中に marks the destination (“inside the box”) for the movement verb 入ります.",
          ],
        ],
        [
          "cloze",
          [
            "学生|が|新しい|店|（　）|入ります|。",
            "に",
            ["を", "の"],
            "に marks 新しい店 as the destination the student enters with 入ります.",
            "A student enters the new shop.",
          ],
          [
            "友だち|は|銀行|（　）|入ります|。",
            "に",
            ["と", "か"],
            "With 入ります, use に after 銀行 to mark the building being entered.",
            "My friend enters the bank.",
          ],
        ],
        [
          "comprehension",
          [
            "子ども|が|公園|に|入ります|。",
            "A child enters the park.",
            [
              "A child is outside the park.",
              "An adult enters the hotel.",
            ],
            "公園に入ります combines destination 公園に with the polite verb 入ります.",
          ],
          [
            "私|は|二階|の|部屋|に|入ります|。",
            "I enter the room on the second floor.",
            [
              "I am on the first floor.",
              "My friend enters the station.",
            ],
            "二階の部屋に marks the second-floor room as the destination of 入ります.",
          ],
        ],
        [
          "cloze",
          [
            "犬|が|小さい|部屋|（　）|入ります|。",
            "に",
            ["を", "は"],
            "Use に with 入ります to mark 小さい部屋 as the place the dog enters.",
            "A dog enters the small room.",
          ],
          [
            "あの|人|は|会社|（　）|入ります|。",
            "に",
            ["の", "と"],
            "に marks 会社 (“the company / office”) as the destination of 入ります.",
            "That person enters the office.",
          ],
        ],
      ],
      // Pattern 2: grammar:wo-object
      [
        [
          "comprehension",
          [
            "私|は|白い|箱|を|上げます|。",
            "I lift the white box.",
            [
              "I lower the white box.",
              "There is a white box here.",
            ],
            "白い箱を marks the white box as the direct object of 上げます (“raise / lift”).",
          ],
          [
            "先生|は|新しい|本|を|下げます|。",
            "The teacher lowers the new book.",
            [
              "The teacher lifts the new book.",
              "The teacher enters the library.",
            ],
            "新しい本を marks the direct object acted on by 下げます (“lower”).",
          ],
        ],
        [
          "cloze",
          [
            "友だち|が|小さい|テレビ|（　）|上げます|。",
            "を",
            ["に", "の"],
            "を marks 小さいテレビ as the direct object lifted by 上げます.",
            "My friend lifts the small television.",
          ],
          [
            "学生|は|大きい|かばん|（　）|下げます|。",
            "を",
            ["と", "か"],
            "Use direct-object marker を before 下げます (“lower the big bag”).",
            "The student lowers the big bag.",
          ],
        ],
        [
          "comprehension",
          [
            "三人|が|大きい|机|を|上げます|。",
            "Three people lift the big desk.",
            [
              "Two people lower the small desk.",
              "There are three desks in the room.",
            ],
            "大きい机を marks what the three people lift with 上げます.",
          ],
          [
            "大人|が|時計|を|下げます|。",
            "An adult lowers the clock.",
            [
              "An adult lifts the clock.",
              "A child enters the room.",
            ],
            "時計を marks the clock as the direct object of 下げます.",
          ],
        ],
        [
          "cloze",
          [
            "私|は|本|（　）|三つ|上げます|。",
            "を",
            ["が", "に"],
            "を marks 本 as the direct object of 上げます (“lift three books”).",
            "I lift three books.",
          ],
          [
            "あの|人|は|箱|（　）|一つ|下げます|。",
            "を",
            ["は", "の"],
            "を marks 箱 as the direct object lowered by 下げます.",
            "That person lowers one box.",
          ],
        ],
      ],
      // Pattern 3: grammar:masu-polite
      [
        [
          "comprehension",
          [
            "私|は|この|店|に|入りません|。",
            "I do not enter this shop.",
            [
              "I enter this shop.",
              "There is no shop here.",
            ],
            "〜ません is the polite negative ending: 入りません means “do not enter.”",
          ],
          [
            "子ども|は|大きい|机|を|上げません|。",
            "The child does not lift the big desk.",
            [
              "The child lifts the big desk.",
              "The child lowers the small box.",
            ],
            "上げません uses polite negative 〜ません to say the child does not lift the desk.",
          ],
        ],
        [
          "cloze",
          [
            "犬|は|図書館|に|（　）|。",
            "入りません",
            ["入ります", "います"],
            "Use the polite negative 入りません to say “Dogs do not enter the library.”",
            "The dog does not enter the library.",
          ],
          [
            "私|は|この|箱|を|（　）|。",
            "下げません",
            ["下げます", "あります"],
            "下げません is the polite negative of 下げます (“I do not lower this box”).",
            "I do not lower this box.",
          ],
        ],
        [
          "comprehension",
          [
            "友だち|は|ホテル|に|入ります|。",
            "My friend enters the hotel.",
            [
              "My friend does not enter the hotel.",
              "My friend was at the hotel.",
            ],
            "入ります uses the polite affirmative 〜ます ending (“enters”).",
          ],
          [
            "あの|人|は|かばん|を|下げません|。",
            "That person does not lower the bag.",
            [
              "That person lowers the bag.",
              "That person lifts the bag.",
            ],
            "下げません uses polite negative 〜ません to negate the action.",
          ],
        ],
        [
          "cloze",
          [
            "先生|は|部屋|に|（　）|。",
            "入ります",
            ["入りません", "です"],
            "入ります is the polite affirmative verb for “The teacher enters the room.”",
            "The teacher enters the room.",
          ],
          [
            "二人|は|新しい|テレビ|を|（　）|。",
            "上げます",
            ["上げません", "でした"],
            "上げます is the polite affirmative verb for “The two people lift the new television.”",
            "The two people lift the new television.",
          ],
        ],
      ],
    ],
  },
};

let totalPrimary = 0;
let totalFollowUp = 0;
const globalSentences = new Set();

// Also seed globalSentences with Pack 1 pilot bank so zero cross-pack duplicates exist.
const pack1Bank = JSON.parse(
  fs.readFileSync(new URL("../data/grammar-pilot-bank.json", import.meta.url)),
);
for (const p of pack1Bank.patterns) {
  for (const q of p.questions) {
    globalSentences.add(q.japanese);
    globalSentences.add(q.followUp.japanese);
  }
}

for (const packNum of [2, 3, 4]) {
  const cfg = PACK_SPECS[packNum];
  const pack = JSON.parse(
    fs.readFileSync(
      new URL(`../data/context-pack-${packNum}.json`, import.meta.url),
    ),
  );
  const lex = { ...baseLex };
  for (const p of pack.patterns) {
    for (const q of p.questions) {
      globalSentences.add(q.japanese);
      globalSentences.add(q.followUp.japanese);
      for (const w of [...q.words, ...q.followUp.words]) {
        if (!w.blank && !w.punctuation) lex[w.text] = w;
      }
    }
  }

  pack.patterns.forEach((p, pi) => {
    const slug = p.id.slice(8);
    cfg.specs[pi].forEach(([kind, a, b], i) => {
      const n = i + 3;
      const q = buildQuestion(
        `question:${slug}-${n}`,
        kind,
        ...a.slice(0, 4),
        cfg.keys[pi][i],
        a[4],
        lex,
      );
      const fu = buildQuestion(
        `followup:${slug}-${n}`,
        kind,
        ...b.slice(0, 4),
        cfg.followKeys[pi][i],
        b[4],
        lex,
      );
      const workedJp = fu.japanese.replace("（　）", b[1]);
      const workedReading = fu.reading.replace("（　）", lex[b[1]]?.kana ?? b[1]);
      fu.workedExample = {
        japanese: workedJp,
        reading: workedReading,
        english: kind === "cloze" ? b[4] : b[1],
        breakdown: b[3],
      };
      q.followUp = fu;
      q.patternId = p.id;
      q.conceptTag = `${slug}:variant-${n}`;

      if (globalSentences.has(q.japanese)) {
        throw Error(`Duplicate primary sentence: ${q.japanese}`);
      }
      globalSentences.add(q.japanese);
      if (globalSentences.has(fu.japanese)) {
        throw Error(`Duplicate follow-up sentence: ${fu.japanese}`);
      }
      globalSentences.add(fu.japanese);

      p.questions.push(q);
      totalPrimary++;
      totalFollowUp++;
    });

    // Verify invariants per pattern: 6 primary (3 comp, 3 cloze), 2 A / 2 B / 2 C each
    if (p.questions.length !== 6) {
      throw Error(`${p.id} expected 6 questions, got ${p.questions.length}`);
    }
    for (const kind of ["comprehension", "cloze"]) {
      const c = p.questions.filter((q) => q.kind === kind).length;
      if (c !== 3) throw Error(`${p.id} expected 3 ${kind}, got ${c}`);
    }
    for (const scope of ["primary", "followup"]) {
      const keys = p.questions.map((q) =>
        scope === "primary" ? q.correctChoice : q.followUp.correctChoice,
      );
      for (const k of "ABC") {
        const count = keys.filter((x) => x === k).length;
        if (count !== 2) {
          throw Error(`${p.id} ${scope} expected 2 ${k}, got ${count}`);
        }
      }
    }
  });

  pack.label = cfg.label;
  pack.bankVersion = 1;
  validateContextPack(pack);
  fs.writeFileSync(
    new URL(cfg.outFile, import.meta.url),
    JSON.stringify(pack, null, 2) + "\n",
  );
}

console.log(
  `Built Packs 2–4 review banks: +${totalPrimary} primary and +${totalFollowUp} follow-up sentences (${totalPrimary + totalFollowUp} new sentences total; original context packs unchanged).`,
);
