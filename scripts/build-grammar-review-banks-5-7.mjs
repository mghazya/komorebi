// Original review-bank additions for Beginner Packs 5–7.
// Existing data/context-pack-{5,6,7}.json files are read-only; all existing IDs remain stable.
import fs from "node:fs";
import { validateContextPack } from "../context.mjs";

const lexEntries = [
  ["この", "この", "kono", "this (before a noun)"],
  ["その", "その", "sono", "that (before a noun)"],
  ["あの", "あの", "ano", "that over there (before a noun)"],
  ["これ", "これ", "kore", "this thing"],
  ["ここ", "ここ", "koko", "here"],
  ["あそこ", "あそこ", "asoko", "over there"],
  ["私", "わたし", "watashi", "I; me"],
  ["友だち", "ともだち", "tomodachi", "friend"],
  ["先生", "せんせい", "sensei", "teacher"],
  ["学生", "がくせい", "gakusei", "student"],
  ["人", "ひと", "hito", "person"],
  ["大人", "おとな", "otona", "adult"],
  ["子ども", "こども", "kodomo", "child"],
  ["女の人", "おんなのひと", "onna no hito", "woman"],
  ["男の人", "おとこのひと", "otoko no hito", "man"],
  ["一人", "ひとり", "hitori", "one person"],
  ["二人", "ふたり", "futari", "two people"],
  ["三人", "さんにん", "sannin", "three people"],
  ["犬", "いぬ", "inu", "dog"],
  ["猫", "ねこ", "neko", "cat"],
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
  ["店", "みせ", "mise", "shop"],
  ["銀行", "ぎんこう", "ginkou", "bank"],
  ["公園", "こうえん", "kouen", "park"],
  ["図書館", "としょかん", "toshokan", "library"],
  ["会社", "かいしゃ", "kaisha", "company; office"],
  ["学校", "がっこう", "gakkou", "school"],
  ["家", "いえ", "ie", "house; home"],
  ["中", "なか", "naka", "inside"],
  ["上", "うえ", "ue", "top; above"],
  ["近く", "ちかく", "chikaku", "nearby; vicinity"],
  ["箱", "はこ", "hako", "box"],
  ["机", "つくえ", "tsukue", "desk"],
  ["かばん", "かばん", "kaban", "bag"],
  ["時計", "とけい", "tokei", "clock; watch"],
  ["水", "みず", "mizu", "water"],
  ["お茶", "おちゃ", "ocha", "tea"],
  ["コーヒー", "コーヒー", "koohii", "coffee"],
  ["パン", "パン", "pan", "bread"],
  ["りんご", "りんご", "ringo", "apple"],
  ["手", "て", "te", "hand"],
  ["力", "ちから", "chikara", "strength; power"],
  ["一時", "いちじ", "ichiji", "1 o'clock"],
  ["二時", "にじ", "niji", "2 o'clock"],
  ["三時", "さんじ", "sanji", "3 o'clock"],
  ["四時", "よじ", "yoji", "4 o'clock"],
  ["五時", "ごじ", "goji", "5 o'clock"],
  ["六時", "ろくじ", "rokuji", "6 o'clock"],
  ["七時", "しちじ", "shichiji", "7 o'clock"],
  ["八時", "はちじ", "hachiji", "8 o'clock"],
  ["九時", "くじ", "kuji", "9 o'clock"],
  ["十時", "じゅうじ", "juuji", "10 o'clock"],
  ["昨日", "きのう", "kinou", "yesterday"],
  ["今日", "きょう", "kyou", "today"],
  ["大きい", "おおきい", "ookii", "big"],
  ["大きくない", "おおきくない", "ookikunai", "not big"],
  ["小さい", "ちいさい", "chiisai", "small"],
  ["小さくない", "ちいさくない", "chiisakunai", "not small"],
  ["長い", "ながい", "nagai", "long"],
  ["長くない", "ながくない", "nagakunai", "not long"],
  ["高い", "たかい", "takai", "tall; high; expensive"],
  ["高くない", "たかくない", "takakunai", "not tall / not expensive"],
  ["新しい", "あたらしい", "atarashii", "new"],
  ["新しくない", "あたらしくない", "atarashikunai", "not new"],
  ["古い", "ふるい", "furui", "old (things)"],
  ["白い", "しろい", "shiroi", "white"],
  ["広い", "ひろい", "hiroi", "wide; spacious"],
  ["広くない", "ひろくない", "hirokunai", "not spacious"],
  ["明るい", "あかるい", "akarui", "bright"],
  ["静か", "しずか", "shizuka", "quiet"],
  ["きれい", "きれい", "kirei", "clean; pretty"],
  ["は", "わ", "wa", "topic marker"],
  ["が", "が", "ga", "subject marker / but (conjunction)"],
  ["を", "を", "o", "direct object marker"],
  ["に", "に", "ni", "time / destination / location marker"],
  ["で", "で", "de", "action location marker"],
  ["と", "と", "to", "with (accompaniment)"],
  ["の", "の", "no", "noun-linking particle"],
  ["から", "から", "kara", "from"],
  ["まで", "まで", "made", "until; to (extent)"],
  ["です", "です", "desu", "polite copula"],
  ["あります", "あります", "arimasu", "exists (inanimate)"],
  ["ありません", "ありません", "arimasen", "does not exist / do not have"],
  ["います", "います", "imasu", "exists (living)"],
  ["買います", "かいます", "kaimasu", "buy (polite)"],
  ["買いました", "かいました", "kaimashita", "bought (polite past)"],
  ["飲みます", "のみます", "nomimasu", "drink (polite)"],
  ["読みます", "よみます", "yomimasu", "read (polite)"],
  ["読みました", "よみました", "yomimashita", "read (polite past)"],
  ["読みませんでした", "よみませんでした", "yomimasendeshita", "did not read (polite past)"],
  ["食べます", "たべます", "tabemasu", "eat (polite)"],
  ["話します", "はなします", "hanashimasu", "talk; speak (polite)"],
  ["休みます", "やすみます", "yasumimasu", "rest (polite)"],
  ["勉強します", "べんきょうします", "benkyoushimasu", "study (polite)"],
  ["働きます", "はたらきます", "hatarakimasu", "work (polite)"],
  ["歩きます", "あるきます", "arukimasu", "walk (polite)"],
  ["見ます", "みます", "mimasu", "look at; watch (polite)"],
  ["行きます", "いきます", "ikimasu", "go (polite)"],
  ["行きました", "いきました", "ikimashita", "went (polite past)"],
  ["行きませんでした", "いきませんでした", "ikimasendeshita", "did not go (polite past)"],
  ["来ます", "きます", "kimasu", "come (polite)"],
  ["入ります", "はいります", "hairimasu", "enter (polite)"],
  ["入りました", "はいりました", "hairimashita", "entered (polite past)"],
  ["入りませんでした", "はいりませんでした", "hairimasendeshita", "did not enter (polite past)"],
  ["出ます", "でます", "demasu", "leave; exit (polite)"],
  ["上がります", "あがります", "agarimasu", "go up; climb (polite)"],
  ["上げます", "あげます", "agemasu", "lift; raise (polite)"],
  ["上げました", "あげました", "agemashita", "lifted; raised (polite past)"],
  ["下げませんでした", "さげませんでした", "sagemasendeshita", "did not lower (polite past)"],
  ["降ります", "おります", "orimasu", "get off; go down (polite)"],
];

const SUBJECT_LINKS = {
  山: "vocabulary:山",
  川: "vocabulary:川",
  木: "vocabulary:木",
  本: "vocabulary:本",
  水: "vocabulary:水",
  人: "vocabulary:人",
  大人: "vocabulary:大人",
  一人: "vocabulary:一人",
  二人: "vocabulary:二人",
  三人: "vocabulary:三人",
  入り口: "vocabulary:入り口",
  出口: "vocabulary:出口",
  大きい: "vocabulary:大きい",
  小さい: "vocabulary:小さい",
  白い: "vocabulary:白い",
  手: "vocabulary:手",
  力: "vocabulary:力",
  犬: "vocabulary:犬",
  入ります: "vocabulary:入る",
  入りました: "vocabulary:入る",
  入りませんでした: "vocabulary:入る",
  上がります: "vocabulary:上がる",
  上げました: "vocabulary:上げる",
  下げませんでした: "vocabulary:下げる",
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

const PACK_SPECS = {
  5: {
    label: "Grammar review bank · Pack 5 · 3 patterns",
    outFile: "../data/grammar-review-bank-5.json",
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
      // Pattern 1: grammar:de-action
      [
        [
          "comprehension",
          [
            "学生|は|図書館|で|日本語|を|勉強します|。",
            "The student studies Japanese at the library.",
            [
              "The student goes to the library.",
              "There is a Japanese book in the library.",
            ],
            "図書館で uses で to mark the library as the place where the action (勉強します) happens.",
          ],
          [
            "私|は|公園|で|パン|を|食べます|。",
            "I eat bread in the park.",
            [
              "I buy bread at the station.",
              "There is bread in the park.",
            ],
            "公園で marks the park as the location of the action 食べます (“eat”).",
          ],
        ],
        [
          "cloze",
          [
            "友だち|は|店|（　）|コーヒー|を|飲みます|。",
            "で",
            ["に", "を"],
            "Use で to mark 店 as the place where an action (飲みます, drinking) takes place.",
            "My friend drinks coffee at the shop.",
          ],
          [
            "先生|は|学校|（　）|英語|を|話します|。",
            "で",
            ["の", "が"],
            "で marks 学校 as the location where the teacher performs the action 話します.",
            "The teacher speaks English at school.",
          ],
        ],
        [
          "comprehension",
          [
            "あの|人|は|会社|で|働きます|。",
            "That person works at the company.",
            [
              "That person rests at the hotel.",
              "That person leaves the company.",
            ],
            "会社で marks the workplace where 働きます (“works”) happens.",
          ],
          [
            "子ども|は|家|で|本|を|読みます|。",
            "The child reads a book at home.",
            [
              "The child buys a book at the shop.",
              "There is a child inside the house.",
            ],
            "家で marks home as the location of reading (読みます).",
          ],
        ],
        [
          "cloze",
          [
            "私|は|新しい|店|（　）|りんご|を|買います|。",
            "で",
            ["に", "と"],
            "買います (“buy”) is an action, so its location (新しい店) takes で.",
            "I buy apples at the new shop.",
          ],
          [
            "二人|は|公園|（　）|休みます|。",
            "で",
            ["を", "の"],
            "Use で after 公園 to mark where the two people rest (休みます).",
            "The two people rest in the park.",
          ],
        ],
      ],
      // Pattern 2: grammar:to-accompaniment
      [
        [
          "comprehension",
          [
            "私|は|先生|と|図書館|に|行きます|。",
            "I go to the library with the teacher.",
            [
              "The teacher goes to the library alone.",
              "I study at the teacher’s library.",
            ],
            "先生と marks the person accompanying the speaker (“with the teacher”).",
          ],
          [
            "学生|は|友だち|と|日本語|を|勉強します|。",
            "The student studies Japanese with a friend.",
            [
              "The student talks about a friend.",
              "There is a student and a friend at school.",
            ],
            "友だちと means “with a friend” when paired with the action 勉強します.",
          ],
        ],
        [
          "cloze",
          [
            "子ども|は|犬|（　）|公園|を|歩きます|。",
            "と",
            ["の", "に"],
            "と marks 犬 as the companion walking with the child (“with the dog”).",
            "The child walks in the park with the dog.",
          ],
          [
            "私|は|友だち|（　）|店|で|お茶|を|飲みます|。",
            "と",
            ["で", "を"],
            "Use と after 友だち to express doing the action together (“with a friend”).",
            "I drink tea at the shop with my friend.",
          ],
        ],
        [
          "comprehension",
          [
            "男の人|は|先生|と|話します|。",
            "The man talks with the teacher.",
            [
              "The man is a teacher.",
              "The man enters the school.",
            ],
            "先生と話します uses と to mark the person the man speaks with.",
          ],
          [
            "私|は|大人|と|大きい|橋|を|見ます|。",
            "I look at the big bridge with an adult.",
            [
              "An adult walks from the big bridge.",
              "I see an adult on the bridge.",
            ],
            "大人と means “with an adult,” accompanying the verb 見ます.",
          ],
        ],
        [
          "cloze",
          [
            "三人|は|先生|（　）|山|に|行きます|。",
            "と",
            ["を", "で"],
            "と marks 先生 as the person going together with the three people.",
            "The three people go to the mountain with the teacher.",
          ],
          [
            "女の人|は|子ども|（　）|ホテル|で|パン|を|食べます|。",
            "と",
            ["に", "が"],
            "Use と after 子ども to say the woman eats bread with the child.",
            "The woman eats bread at the hotel with the child.",
          ],
        ],
      ],
      // Pattern 3: grammar:kara-origin
      [
        [
          "comprehension",
          [
            "先生|は|学校|から|来ます|。",
            "The teacher comes from the school.",
            [
              "The teacher goes to the school.",
              "The teacher studies at the school.",
            ],
            "学校から marks the starting point of movement (“from the school”).",
          ],
          [
            "私|は|家|から|駅|に|歩きます|。",
            "I walk from home to the station.",
            [
              "I walk from the station to home.",
              "I rest at home near the station.",
            ],
            "家から marks home as the origin of walking.",
          ],
        ],
        [
          "cloze",
          [
            "学生|は|図書館|（　）|歩きます|。",
            "から",
            ["を", "の"],
            "から marks 図書館 as the starting point (“walks from the library”).",
            "The student walks from the library.",
          ],
          [
            "友だち|は|銀行|（　）|来ます|。",
            "から",
            ["で", "と"],
            "Use から after 銀行 to show where the friend is coming from.",
            "My friend comes from the bank.",
          ],
        ],
        [
          "comprehension",
          [
            "子ども|は|公園|から|家|に|行きます|。",
            "The child goes home from the park.",
            [
              "The child goes to the park from home.",
              "The child is in the park.",
            ],
            "公園から marks the park as the starting point of movement.",
          ],
          [
            "あの|人|は|ビル|の|出口|から|出ます|。",
            "That person exits from the building exit.",
            [
              "That person enters through the building entrance.",
              "That person works at the building.",
            ],
            "出口から marks the exit as the point the person leaves from.",
          ],
        ],
        [
          "cloze",
          [
            "犬|は|川|（　）|上がります|。",
            "から",
            ["に", "を"],
            "から marks 川 as the starting point (“climbs up out of / from the river”).",
            "The dog climbs up from the river.",
          ],
          [
            "私|は|会社|（　）|歩きます|。",
            "から",
            ["が", "の"],
            "から marks 会社 as where the walk starts (“walk from the office”).",
            "I walk from the office.",
          ],
        ],
      ],
    ],
  },
  6: {
    label: "Grammar review bank · Pack 6 · 3 patterns",
    outFile: "../data/grammar-review-bank-6.json",
    keys: [
      ["A", "A", "B", "C"],
      ["A", "B", "C", "C"],
      ["A", "B", "B", "C"],
    ],
    followKeys: [
      ["A", "B", "C", "C"],
      ["A", "B", "B", "C"],
      ["A", "A", "B", "C"],
    ],
    specs: [
      // Pattern 1: grammar:ni-time
      [
        [
          "comprehension",
          [
            "私|は|六時|に|家|を|出ます|。",
            "I leave home at 6 o'clock.",
            [
              "I arrive home at 8 o'clock.",
              "I rest at home for six hours.",
            ],
            "六時に marks the specific clock time (6 o'clock) when the action happens.",
          ],
          [
            "学生|は|九時|に|学校|に|入ります|。",
            "The student enters the school at 9 o'clock.",
            [
              "The student leaves the school at 9 o'clock.",
              "There are nine students at school.",
            ],
            "九時に marks the specific time point (9 o'clock) with に.",
          ],
        ],
        [
          "cloze",
          [
            "友だち|は|二時|（　）|図書館|に|来ます|。",
            "に",
            ["で", "を"],
            "Specific clock times like 二時 (2 o'clock) take the particle に.",
            "My friend comes to the library at 2 o'clock.",
          ],
          [
            "先生|は|四時|（　）|会社|を|出ます|。",
            "に",
            ["の", "と"],
            "Use に after a specific clock time (四時) to mark when the action occurs.",
            "The teacher leaves the office at 4 o'clock.",
          ],
        ],
        [
          "comprehension",
          [
            "大人|は|五時|に|店|で|パン|を|買います|。",
            "The adult buys bread at the shop at 5 o'clock.",
            [
              "The adult buys five breads at the shop.",
              "The adult enters the shop at 3 o'clock.",
            ],
            "五時に marks the clock time (5 o'clock), and 店で marks where the buying happens.",
          ],
          [
            "私|は|十時|に|部屋|で|休みます|。",
            "I rest in my room at 10 o'clock.",
            [
              "I study in my room at 1 o'clock.",
              "I leave my room at 10 o'clock.",
            ],
            "十時に marks 10 o'clock as the time of resting.",
          ],
        ],
        [
          "cloze",
          [
            "子ども|は|七時|（　）|家|に|行きます|。",
            "に",
            ["が", "から"],
            "七時 is a specific point in time, so mark it with に.",
            "The child goes home at 7 o'clock.",
          ],
          [
            "私|は|八時|（　）|コーヒー|を|飲みます|。",
            "に",
            ["を", "で"],
            "Use に after 八時 to say “at 8 o'clock.”",
            "I drink coffee at 8 o'clock.",
          ],
        ],
      ],
      // Pattern 2: grammar:kara-made
      [
        [
          "comprehension",
          [
            "私|は|二時|から|五時|まで|働きます|。",
            "I work from 2 o'clock until 5 o'clock.",
            [
              "I rest from 2 o'clock until 5 o'clock.",
              "I work at 2 o'clock.",
            ],
            "二時から五時まで gives both the start time (から) and end time (まで).",
          ],
          [
            "学生|は|家|から|学校|まで|歩きます|。",
            "The student walks from home to school.",
            [
              "The student walks from school to the station.",
              "The student studies at school.",
            ],
            "家から学校まで pairs origin から with endpoint まで.",
          ],
        ],
        [
          "cloze",
          [
            "先生|は|八時|から|十時|（　）|本|を|読みます|。",
            "まで",
            ["に", "を"],
            "まで pairs with から to mark the end time (“until 10 o'clock”).",
            "The teacher reads books from 8 o'clock until 10 o'clock.",
          ],
          [
            "私|は|銀行|から|公園|（　）|歩きます|。",
            "まで",
            ["で", "の"],
            "まで marks 公園 as the endpoint paired with 銀行から (“from the bank to the park”).",
            "I walk from the bank to the park.",
          ],
        ],
        [
          "comprehension",
          [
            "店|から|橋|まで|子ども|が|歩きます|。",
            "A child walks from the shop to the bridge.",
            [
              "A child rests under the bridge.",
              "An adult walks from the bridge to the station.",
            ],
            "店から橋まで gives the route from the shop (から) to the bridge (まで).",
          ],
          [
            "友だち|は|四時|から|六時|まで|図書館|で|勉強します|。",
            "My friend studies at the library from 4 o'clock until 6 o'clock.",
            [
              "My friend leaves the library at 4 o'clock.",
              "My friend studies from 6 o'clock until 8 o'clock.",
            ],
            "四時から六時まで marks the full study span from 4 to 6.",
          ],
        ],
        [
          "cloze",
          [
            "私|は|三時|（　）|四時|まで|お茶|を|飲みます|。",
            "から",
            ["まで", "を"],
            "から marks the starting time paired with 四時まで (“from 3 until 4”).",
            "I drink tea from 3 o'clock until 4 o'clock.",
          ],
          [
            "二人|は|駅|（　）|図書館|まで|歩きます|。",
            "から",
            ["と", "が"],
            "Use から after 駅 to mark the starting point paired with 図書館まで.",
            "The two people walk from the station to the library.",
          ],
        ],
      ],
      // Pattern 3: grammar:mashita-past
      [
        [
          "comprehension",
          [
            "昨日|、|私|は|本|を|読みました|。",
            "Yesterday, I read a book.",
            [
              "Yesterday, I did not read a book.",
              "Today, I buy a book.",
            ],
            "読みました is the polite past affirmative form of 読む (“read”).",
          ],
          [
            "昨日|、|友だち|は|公園|に|行きませんでした|。",
            "Yesterday, my friend did not go to the park.",
            [
              "Yesterday, my friend went to the park.",
              "Today, my friend enters the park.",
            ],
            "行きませんでした uses polite past negative 〜ませんでした (“did not go”).",
          ],
        ],
        [
          "cloze",
          [
            "昨日|、|私|は|店|で|水|を|（　）|。",
            "買いました",
            ["買います", "です"],
            "昨日 (yesterday) requires the polite past affirmative 買いました (“bought”).",
            "Yesterday, I bought water at the shop.",
          ],
          [
            "昨日|、|学生|は|図書館|に|（　）|。",
            "行きました",
            ["行きます", "います"],
            "With 昨日 (yesterday), use polite past 行きました (“went”).",
            "Yesterday, the student went to the library.",
          ],
        ],
        [
          "comprehension",
          [
            "先生|は|昨日|、|部屋|に|入りませんでした|。",
            "The teacher did not enter the room yesterday.",
            [
              "The teacher entered the room yesterday.",
              "The teacher enters the room today.",
            ],
            "入りませんでした is the polite past negative (“did not enter”).",
          ],
          [
            "昨日|、|大人|は|大きい|箱|を|上げました|。",
            "Yesterday, the adult lifted the big box.",
            [
              "Yesterday, the adult lowered the big box.",
              "Yesterday, the adult did not lift the big box.",
            ],
            "上げました is the polite past affirmative of 上げる (“lifted”).",
          ],
        ],
        [
          "cloze",
          [
            "昨日|、|私|は|英語|の|本|を|（　）|。",
            "読みませんでした",
            ["読みます", "あります"],
            "読みませんでした is the polite past negative (“did not read”).",
            "Yesterday, I did not read the English book.",
          ],
          [
            "昨日|、|あの|人|は|小さい|箱|を|（　）|。",
            "下げませんでした",
            ["下げます", "でした"],
            "下げませんでした is the polite past negative (“did not lower”).",
            "Yesterday, that person did not lower the small box.",
          ],
        ],
      ],
    ],
  },
  7: {
    label: "Grammar review bank · Pack 7 · 3 patterns",
    outFile: "../data/grammar-review-bank-7.json",
    keys: [
      ["A", "B", "B", "C"],
      ["A", "A", "B", "C"],
      ["A", "B", "C", "C"],
    ],
    followKeys: [
      ["A", "A", "B", "C"],
      ["A", "B", "C", "C"],
      ["A", "B", "B", "C"],
    ],
    specs: [
      // Pattern 1: grammar:i-adjective
      [
        [
          "comprehension",
          [
            "この|町|に|新しい|図書館|が|あります|。",
            "There is a new library in this town.",
            [
              "There is an old hotel in this town.",
              "This town is very big.",
            ],
            "新しい modifies 図書館 directly without の: 新しい図書館 (“a new library”).",
          ],
          [
            "あの|白い|橋|は|長い|です|。",
            "That white bridge is long.",
            [
              "That big mountain is white.",
              "That bridge is short and old.",
            ],
            "白い directly modifies 橋 (“white bridge”), and 長いです is the predicate (“is long”).",
          ],
        ],
        [
          "cloze",
          [
            "部屋|の|中|に|（　）|机|が|あります|。",
            "小さい",
            ["小さくに", "小さいの"],
            "An い-adjective modifies a noun directly with its 〜い form: 小さい机 (“a small desk”).",
            "There is a small desk inside the room.",
          ],
          [
            "公園|の|近く|に|（　）|ビル|が|あります|。",
            "高い",
            ["高くの", "高いの"],
            "Use the dictionary form 高い directly before ビル without の: 高いビル (“a tall building”).",
            "There is a tall building near the park.",
          ],
        ],
        [
          "comprehension",
          [
            "その|部屋|は|明るい|です|。",
            "That room is bright.",
            [
              "That room is old.",
              "That room is small.",
            ],
            "明るい + です forms a polite adjective predicate (“is bright”).",
          ],
          [
            "この|公園|は|広い|です|。",
            "This park is spacious.",
            [
              "This park is tall.",
              "This park is white.",
            ],
            "広いです uses the predicate い-adjective 広い (“spacious / wide”) + です.",
          ],
        ],
        [
          "cloze",
          [
            "私|は|（　）|かばん|を|買いました|。",
            "新しい",
            ["新しくに", "新しいの"],
            "新しい modifies かばん directly without の (“bought a new bag”).",
            "I bought a new bag.",
          ],
          [
            "机|の|上|に|（　）|箱|が|あります|。",
            "白い",
            ["白くに", "白いの"],
            "白い modifies 箱 directly: 白い箱 (“a white box”).",
            "There is a white box on the desk.",
          ],
        ],
      ],
      // Pattern 2: grammar:adjective-negative
      [
        [
          "comprehension",
          [
            "この|川|は|長くない|です|。",
            "This river is not long.",
            [
              "This river is very long.",
              "This river is not wide.",
            ],
            "長くないです drops the final い of 長い and adds くないです (“is not long”).",
          ],
          [
            "その|時計|は|高くない|です|。",
            "That watch is not expensive.",
            [
              "That watch is very expensive.",
              "That watch is not new.",
            ],
            "高くないです negates 高い (“expensive / tall”) with 〜くないです.",
          ],
        ],
        [
          "cloze",
          [
            "この|本|は|（　）|です|。",
            "新しくない",
            ["新しいない", "新しいません"],
            "To negate an い-adjective, replace the final い with くない: 新しい → 新しくないです.",
            "This book is not new.",
          ],
          [
            "あの|箱|は|（　）|です|。",
            "大きくない",
            ["大きいない", "大きいません"],
            "Drop the final い of 大きい and add くない: 大きくないです (“is not big”).",
            "That box is not big.",
          ],
        ],
        [
          "comprehension",
          [
            "私|の|かばん|は|小さくない|です|。",
            "My bag is not small.",
            [
              "My bag is very small.",
              "My bag is not white.",
            ],
            "小さくないです negates 小さい (“small”) using 〜くないです.",
          ],
          [
            "この|町|の|駅|は|大きくない|です|。",
            "This town’s station is not big.",
            [
              "This town’s station is big.",
              "There is no station in this town.",
            ],
            "大きくないです means “is not big.”",
          ],
        ],
        [
          "cloze",
          [
            "この|橋|は|（　）|です|。",
            "長くない",
            ["長いない", "長いありません"],
            "Replace final い of 長い with くない to form the polite negative 長くないです.",
            "This bridge is not long.",
          ],
          [
            "あの|店|は|（　）|です|。",
            "広くない",
            ["広いない", "広いません"],
            "Drop final い of 広い and add くない: 広くないです (“is not spacious”).",
            "That shop is not spacious.",
          ],
        ],
      ],
      // Pattern 3: grammar:ga-contrast (existing has 2 comprehension -> add 3 cloze + 1 comprehension)
      [
        [
          "cloze",
          [
            "この|店|は|小さい|です|（　）|、|新しい|です|。",
            "が",
            ["の", "を"],
            "が after です joins two contrasting clauses (“This shop is small, but it is new”).",
            "This shop is small, but it is new.",
          ],
          [
            "その|本|は|古い|です|（　）|、|きれい|です|。",
            "が",
            ["に", "と"],
            "が links the two contrasting descriptions: “That book is old, but it is clean.”",
            "That book is old, but it is clean.",
          ],
        ],
        [
          "cloze",
          [
            "コーヒー|は|あります|（　）|、|パン|は|ありません|。",
            "が",
            ["の", "で"],
            "が connects two contrasting statements (“There is coffee, but there is no bread”).",
            "There is coffee, but there is no bread.",
          ],
          [
            "犬|は|います|（　）|、|猫|は|いません|。",
            "が",
            ["を", "から"],
            "Use が after います to contrast the two clauses (“There is a dog, but no cat”).",
            "There is a dog, but there is no cat.",
          ],
        ],
        [
          "comprehension",
          [
            "この|山|は|高くない|です|が|、|きれい|です|。",
            "This mountain is not tall, but it is pretty.",
            [
              "This mountain is tall and pretty.",
              "This mountain is neither tall nor pretty.",
            ],
            "高くないですが joins the first clause with “but” before きれいです.",
          ],
          [
            "図書館|は|広い|です|が|、|静か|です|。",
            "The library is spacious, but it is quiet.",
            [
              "The library is small and bright.",
              "There is a library near the quiet park.",
            ],
            "広いですが links the contrasting traits with “but”: spacious, yet quiet.",
          ],
        ],
        [
          "cloze",
          [
            "駅|は|広い|です|（　）|、|入り口|は|小さい|です|。",
            "が",
            ["と", "に"],
            "が joins the contrasting pair: a spacious station, but a small entrance.",
            "The station is spacious, but the entrance is small.",
          ],
          [
            "私|は|日本語|は|話します|（　）|、|英語|は|話しません|。",
            "が",
            ["の", "を"],
            "が contrasts the two clauses (“I speak Japanese, but I do not speak English”).",
            "I speak Japanese, but I do not speak English.",
          ],
        ],
      ],
    ],
  },
};

// Add missing verbs used in Pack 7 follow-ups
baseLex["いません"] = { text: "いません", kana: "いません", romaji: "imasen", meaning: "does not exist (living)" };
baseLex["話しません"] = { text: "話しません", kana: "はなしません", romaji: "hanashimasen", meaning: "do not speak" };

const globalSentences = new Set();
for (const f of [
  "../data/grammar-pilot-bank.json",
  "../data/grammar-review-bank-2.json",
  "../data/grammar-review-bank-3.json",
  "../data/grammar-review-bank-4.json",
]) {
  const b = JSON.parse(fs.readFileSync(new URL(f, import.meta.url)));
  for (const p of b.patterns) {
    for (const q of p.questions) {
      globalSentences.add(q.japanese);
      globalSentences.add(q.followUp.japanese);
    }
  }
}

let totalPrimary = 0;
let totalFollowUp = 0;

for (const packNum of [5, 6, 7]) {
  const cfg = PACK_SPECS[packNum];
  const pack = JSON.parse(
    fs.readFileSync(new URL(`../data/context-pack-${packNum}.json`, import.meta.url)),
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
  `Built Packs 5–7 review banks: +${totalPrimary} primary and +${totalFollowUp} follow-up sentences (${totalPrimary + totalFollowUp} new sentences total; original context packs unchanged).`,
);
