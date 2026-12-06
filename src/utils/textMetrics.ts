import type { DocumentCategory, ToolId } from "../types/textology";
import type { EditorialIssue } from "../types/textology";

export type { EditorialIssue, EditorialIssueCategory } from "../types/textology";

export interface KeywordFrequencyItem {
  word: string;
  count: number;
  percent: number;
  isOverused: boolean;
}

export interface TextMetricsAnalysis {
  wordCount: number;
  charCount: number;
  charNoSpaces: number;
  sentenceCount: number;
  avgSentenceLength: number;
  sentenceLengthStdDev: number;
  waterPercent: number;
  waterCount: number;
  spamPercent: number;
  classicNausea: number;
  academicNauseaPercent: number;
  lexicalDiversityPercent: number;
  topKeywords: KeywordFrequencyItem[];
  topWaterWords: Array<{ word: string; count: number }>;
  clichesFound: string[];
}

export interface EditorialObservationItem {
  label: string;
  quote: string;
  explanation: string;
}

export interface AiDetectionResult {
  versionHash: string;
  summary: string;
  styleFeatures: string[];
  repetitivePatterns: string[];
  academicNotes: string[];
  templateObservations: EditorialObservationItem[];
  textStrengths: string[];
  editorialRecommendations: string[];
  issues: EditorialIssue[];
  issueCandidateCount?: number;
  issueUnmappedCount?: number;
  analysisSampled: boolean;
  analysisInputChars: number;
  analyzedAt: string;
}

export interface VersionedAnalysisEntry {
  status: "idle" | "loading" | "success" | "error";
  textHash: string;
  result?: AiDetectionResult;
  error?: string;
}

export interface MetricsComparisonItem {
  id: string;
  label: string;
  sourceValue: string;
  editedValue: string;
  deltaLabel: string;
  interpretation: string;
  tone: "neutral" | "positive" | "attention";
}

export interface MetricsComparisonReport {
  items: MetricsComparisonItem[];
  contextualSummary: string;
}

export function hashTextVersion(text: string): string {
  const normalized = text;
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `v_${hex1}${hex2}_${normalized.length}`;
}

// Comprehensive Russian stop-words (prepositions, conjunctions, particles, pronouns, auxiliary words)
const RU_STOP_WORDS = new Set<string>([
  "и", "в", "во", "не", "что", "он", "на", "я", "с", "со", "как", "а", "то", "все", "всё",
  "она", "так", "его", "но", "да", "ты", "к", "у", "же", "вы", "за", "бы", "по", "только",
  "ее", "её", "мне", "было", "вот", "от", "меня", "еще", "ещё", "нет", "о", "из", "ему",
  "теперь", "когда", "даже", "ну", "вдруг", "ли", "если", "уже", "или", "ни", "быть", "был",
  "была", "были", "него", "до", "вас", "нибудь", "опять", "уж", "вам", "ведь", "там", "потом",
  "себя", "ничего", "ей", "может", "они", "тут", "где", "есть", "надо", "ней", "для", "мы",
  "тебя", "их", "чем", "была", "сам", "чтоб", "без", "будто", "чего", "раз", "тоже", "себе",
  "под", "будет", "ж", "тогда", "кто", "этот", "того", "потому", "этого", "какой", "совсем",
  "ним", "здесь", "этом", "один", "почти", "мой", "тем", "чтобы", "нее", "неё", "сейчас",
  "были", "куда", "зачем", "всех", "никогда", "можно", "при", "наконец", "два", "об", "другой",
  "хоть", "после", "над", "больше", "тот", "через", "эти", "нас", "про", "всего", "них",
  "какая", "много", "разве", "три", "эту", "моя", "впрочем", "хорошо", "свою", "этой", "перед",
  "иногда", "лучше", "чуть", "том", "нельзя", "такой", "им", "более", "всегда", "конечно",
  "всю", "между", "это", "эта", "этот", "эти", "который", "которая", "которое", "которые",
  "которых", "которому", "которой", "котором", "данного", "данной", "данный", "данная",
  "данные", "является", "являются", "являлся", "являлась", "свой", "своя", "свое", "своё",
  "свои", "своих", "однако", "также", "причем", "причём", "поскольку", "следовательно",
  "именно", "либо", "весьма", "очень", "довольно", "достаточно", "итак", "кроме", "среди",
  "около", "вокруг", "ввиду", "вследствие", "согласно", "благодаря", "несмотря", "путем",
  "путём", "рамках", "образом", "случае", "очередь", "частности",
]);

const ACADEMIC_WATER_CLICHES = [
  "в настоящее время",
  "на сегодняшний день",
  "в современных условиях",
  "следует отметить",
  "необходимо подчеркнуть",
  "важно отметить",
  "таким образом",
  "в свою очередь",
  "в рамках данного",
  "играет важную роль",
  "оказывает влияние",
  "в конечном счете",
  "в конечном итоге",
  "как показывает практика",
  "подводя итог",
  "можно сделать вывод",
  "в заключение следует",
  "кроме того",
  "более того",
  "не секрет что",
  "общеизвестно что",
  "исходя из вышесказанного",
  "с одной стороны",
  "с другой стороны",
];

// Lightweight Russian suffix stemmer for accurate keyword grouping without heavy NLP dependencies
export function lightStemRu(word: string): string {
  const w = word.toLowerCase().replace(/ё/g, "е");
  if (w.length <= 4) return w;
  return w.replace(
    /(иями|ями|ами|ого|ему|ому|ыми|ими|иях|ях|ах|ов|ев|ей|ом|ем|ам|ям|ой|ий|ый|ая|яя|ое|ее|ие|ые|их|ых|ую|юю|ть|ти|ся|сь|ет|ут|ют|ит|ат|ят|ал|ял|ил|ел|ла|ло|ли|у|ю|а|я|е|и|о|ы)$/,
    ""
  ) || w;
}

export function analyzeTextMetrics(text: string): TextMetricsAnalysis {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      wordCount: 0,
      charCount: 0,
      charNoSpaces: 0,
      sentenceCount: 0,
      avgSentenceLength: 0,
      sentenceLengthStdDev: 0,
      waterPercent: 0,
      waterCount: 0,
      spamPercent: 0,
      classicNausea: 0,
      academicNauseaPercent: 0,
      lexicalDiversityPercent: 0,
      topKeywords: [],
      topWaterWords: [],
      clichesFound: [],
    };
  }

  const charCount = text.length;
  const charNoSpaces = text.replace(/\s+/g, "").length;

  // Tokenize words (Cyrillic & Latin words, ignoring pure punctuation/numbers)
  const rawWords = trimmed.match(/[А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*/g) || [];
  const wordCount = rawWords.length;

  // Sentence segmentation
  const sentences = trimmed
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentenceCount = Math.max(sentences.length, wordCount > 0 ? 1 : 0);

  const sentenceLengths = sentences.map((s) => (s.match(/[А-Яа-яЁёA-Za-z]+/g) || []).length);
  const avgSentenceLength =
    sentenceCount > 0
      ? Number((sentenceLengths.reduce((a, b) => a + b, 0) / sentenceCount).toFixed(1))
      : 0;

  let sentenceLengthStdDev = 0;
  if (sentenceLengths.length > 1) {
    const mean = sentenceLengths.reduce((a, b) => a + b, 0) / sentenceLengths.length;
    const variance =
      sentenceLengths.reduce((sum, len) => sum + Math.pow(len - mean, 2), 0) /
      sentenceLengths.length;
    sentenceLengthStdDev = Number(Math.sqrt(variance).toFixed(1));
  }

  // Water calculation (stop-words + short filler tokens)
  let waterCount = 0;
  const waterFreq = new Map<string, number>();
  const contentStems = new Map<string, { display: string; count: number; forms: Map<string, number> }>();
  let contentWordCount = 0;

  for (const raw of rawWords) {
    const lower = raw.toLowerCase();
    if (RU_STOP_WORDS.has(lower) || lower.length <= 2) {
      waterCount++;
      if (lower.length >= 2) {
        waterFreq.set(lower, (waterFreq.get(lower) || 0) + 1);
      }
    } else {
      contentWordCount++;
      const stem = lightStemRu(lower);
      let entry = contentStems.get(stem);
      if (!entry) {
        entry = { display: lower, count: 0, forms: new Map() };
        contentStems.set(stem, entry);
      }
      entry.count++;
      entry.forms.set(lower, (entry.forms.get(lower) || 0) + 1);
      // Pick shortest/most frequent surface form for clean display
      let bestForm = entry.display;
      let bestFormCount = entry.forms.get(bestForm) || 0;
      for (const [form, cnt] of entry.forms.entries()) {
        if (cnt > bestFormCount || (cnt === bestFormCount && form.length < bestForm.length)) {
          bestForm = form;
          bestFormCount = cnt;
        }
      }
      entry.display = bestForm;
    }
  }

  // Detect clichés in lowercase text
  const lowerText = trimmed.toLowerCase().replace(/ё/g, "е");
  const clichesFound = ACADEMIC_WATER_CLICHES.filter((cliche) =>
    lowerText.includes(cliche.replace(/ё/g, "е"))
  );

  // Add slight weight for boilerplate cliché occurrences if not already counted inside stop words
  const waterPercent =
    wordCount > 0 ? Math.min(100, Number(((waterCount / wordCount) * 100).toFixed(1))) : 0;

  // Keyword frequency & Nausea / Stuffing ("Заспамленность")
  const sortedStems = Array.from(contentStems.values()).sort((a, b) => b.count - a.count);

  const maxStemCount = sortedStems.length > 0 ? sortedStems[0].count : 0;
  const classicNausea = Number(Math.sqrt(maxStemCount).toFixed(2));

  // Share of repeated stems (stems occurring >= 3 times, or >= 2 for short fragments < 80 words)
  const repeatThreshold = wordCount < 80 ? 2 : 3;
  const repeatedTotal = sortedStems
    .filter((s) => s.count >= repeatThreshold)
    .reduce((sum, s) => sum + s.count, 0);

  const academicNauseaPercent =
    wordCount > 0 ? Number(((repeatedTotal / wordCount) * 100).toFixed(1)) : 0;

  // Top-1 keyword share + repeated stems composite for intuitive "Заспамленность %"
  const topKeywordPercent =
    wordCount > 0 && sortedStems.length > 0 ? (sortedStems[0].count / wordCount) * 100 : 0;
  const spamPercent =
    wordCount > 0
      ? Math.min(100, Number(Math.max(topKeywordPercent * 2.2, academicNauseaPercent).toFixed(1)))
      : 0;

  const lexicalDiversityPercent =
    contentWordCount > 0
      ? Number(((contentStems.size / contentWordCount) * 100).toFixed(1))
      : 0;

  const topKeywords: KeywordFrequencyItem[] = sortedStems.slice(0, 10).map((item) => {
    const pct = wordCount > 0 ? Number(((item.count / wordCount) * 100).toFixed(1)) : 0;
    return {
      word: item.display,
      count: item.count,
      percent: pct,
      isOverused: item.count >= 3 && pct >= 3.5,
    };
  });

  const topWaterWords = Array.from(waterFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word, count]) => ({ word, count }));

  return {
    wordCount,
    charCount,
    charNoSpaces,
    sentenceCount,
    avgSentenceLength,
    sentenceLengthStdDev,
    waterPercent,
    waterCount,
    spamPercent,
    classicNausea,
    academicNauseaPercent,
    lexicalDiversityPercent,
    topKeywords,
    topWaterWords,
    clichesFound,
  };
}

export function compareTextMetrics(
  source: TextMetricsAnalysis,
  edited: TextMetricsAnalysis,
  toolUsed: ToolId,
  _category: DocumentCategory
): MetricsComparisonReport {
  const wordDelta = edited.wordCount - source.wordCount;
  const charDelta = edited.charCount - source.charCount;
  const waterDelta = Number((edited.waterPercent - source.waterPercent).toFixed(1));
  const spamDelta = Number((edited.spamPercent - source.spamPercent).toFixed(1));
  const diversityDelta = Number(
    (edited.lexicalDiversityPercent - source.lexicalDiversityPercent).toFixed(1)
  );
  const clichesDelta = edited.clichesFound.length - source.clichesFound.length;
  const avgLenDelta = Number((edited.avgSentenceLength - source.avgSentenceLength).toFixed(1));

  const formatSigned = (n: number, suffix = "") =>
    n > 0 ? `+${n}${suffix}` : n < 0 ? `${n}${suffix}` : `0${suffix}`;
  const volumeInterpretation =
    toolUsed === "shorten"
      ? wordDelta < 0
        ? `Число слов сократилось на ${Math.abs(wordDelta)}.`
        : "В режиме «Сокращение» число слов не уменьшилось; проверьте результат."
      : "Фактическая разница в длине текста.";

  const items: MetricsComparisonItem[] = [
    {
      id: "volume",
      label: "Объём (слова / символы)",
      sourceValue: `${source.wordCount} сл. · ${source.charCount} зн.`,
      editedValue: `${edited.wordCount} сл. · ${edited.charCount} зн.`,
      deltaLabel: `${formatSigned(wordDelta, " сл.")} (${formatSigned(charDelta, " зн.")})`,
      interpretation: volumeInterpretation,
      tone: "neutral",
    },
    {
      id: "water",
      label: "Доля служебных и коротких слов",
      sourceValue: `${source.waterPercent}%`,
      editedValue: `${edited.waterPercent}%`,
      deltaLabel: formatSigned(waterDelta, "%"),
      interpretation: "Локальный подсчёт по списку служебных слов; не оценка ясности или качества.",
      tone: "neutral",
    },
    {
      id: "spam",
      label: "Повторяемость словесных основ",
      sourceValue: `${source.spamPercent}%`,
      editedValue: `${edited.spamPercent}%`,
      deltaLabel: formatSigned(spamDelta, "%"),
      interpretation: "Эвристика повторов основ; повтор термина может быть уместен.",
      tone: "neutral",
    },
    {
      id: "diversity",
      label: "Разнообразие словесных основ",
      sourceValue: `${source.lexicalDiversityPercent}%`,
      editedValue: `${edited.lexicalDiversityPercent}%`,
      deltaLabel: formatSigned(diversityDelta, "%"),
      interpretation: "Отношение уникальных основ к подсчитанным содержательным словам.",
      tone: "neutral",
    },
    {
      id: "rhythm",
      label: "Средняя длина и разброс",
      sourceValue: `${source.avgSentenceLength} сл. (±${source.sentenceLengthStdDev})`,
      editedValue: `${edited.avgSentenceLength} сл. (±${edited.sentenceLengthStdDev})`,
      deltaLabel: formatSigned(avgLenDelta, " сл."),
      interpretation: "Средняя длина предложений в словах и стандартное отклонение.",
      tone: "neutral",
    },
    {
      id: "cliches",
      label: "Совпадения с локальным списком фраз",
      sourceValue: `${source.clichesFound.length}`,
      editedValue: `${edited.clichesFound.length}`,
      deltaLabel: formatSigned(clichesDelta),
      interpretation: "Локальный список не оценивает уместность совпавшей фразы в контексте.",
      tone: "neutral",
    },
  ];

  const contextualSummary =
    "Сравнение показывает только формальные подсчёты двух версий. Изменение метрик само по себе не означает улучшения или ухудшения текста; проверяйте смысл, точность и уместность формулировок.";

  return { items, contextualSummary };
}

