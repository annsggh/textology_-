import type { DocumentCategory, ToolId } from "../types/textology";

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

export interface AiIndicatorItem {
  indicator: string;
  quote: string;
  explanation: string;
}

export interface AiDetectionResult {
  versionHash: string;
  aiProbability: number;
  verdictLabel: string;
  summary: string;
  styleFeatures: string[];
  repetitivePatterns: string[];
  academicNotes: string[];
  aiIndicators: AiIndicatorItem[];
  humanIndicators: string[];
  seoRecommendations: string[];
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
  category: DocumentCategory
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

  // Volume interpretation depends strictly on the selected tool and document type
  let volumeInterpretation = "Объём текста практически не изменился.";
  let volumeTone: "neutral" | "positive" | "attention" = "neutral";
  if (toolUsed === "shorten") {
    if (wordDelta < 0) {
      volumeInterpretation = `Сокращение выполнено: объём уменьшился на ${Math.abs(wordDelta)} сл. в рамках задачи сжатия.`;
      volumeTone = "positive";
    } else if (wordDelta > 0) {
      volumeInterpretation = "Объём увеличился, хотя выбран режим сокращения — проверьте плотность текста.";
      volumeTone = "attention";
    }
  } else if (toolUsed === "expand") {
    if (wordDelta > 0) {
      volumeInterpretation = `Расширение выполнено: добавлено ${wordDelta} сл. для раскрытия связей; проверьте отсутствие лишней воды.`;
      volumeTone = waterDelta > 4 ? "attention" : "positive";
    } else {
      volumeInterpretation = "Объём не вырос — исходные тезисы не потребовали дополнительного развёртывания.";
    }
  } else if (toolUsed === "proofreading") {
    if (Math.abs(wordDelta) <= Math.max(3, Math.round(source.wordCount * 0.05))) {
      volumeInterpretation = "Объём сохранился в пределах корректурной правки.";
      volumeTone = "positive";
    } else {
      volumeInterpretation = "Заметное изменение объёма для режима корректуры — сверьте формулировки.";
      volumeTone = "attention";
    }
  } else {
    volumeInterpretation =
      wordDelta === 0
        ? "Количество слов осталось прежним."
        : `Изменение объёма (${formatSigned(wordDelta, " сл.")}) связано с перестройкой формулировок для «${category}».`;
  }

  // Water interpretation
  let waterInterpretation = "Доля служебных слов осталась на прежнем уровне.";
  let waterTone: "neutral" | "positive" | "attention" = "neutral";
  if (waterDelta <= -1.5) {
    waterInterpretation = "Доля стоп-слов снизилась — фразы стали лаконичнее (проверьте сохранность логических связок).";
    waterTone = "positive";
  } else if (waterDelta >= 2.5) {
    waterInterpretation =
      toolUsed === "academic_style" || toolUsed === "expand"
        ? "Небольшой рост служебных слов возможен из-за развёрнутых синтаксических связок, но стоит проверить текст на лишнюю воду."
        : "Выросла доля служебных слов — проверьте, не появились ли избыточные вводные обороты.";
    waterTone = "attention";
  }

  // Spam / repetitions interpretation
  let spamInterpretation = "Уровень лексических повторов стабилен.";
  let spamTone: "neutral" | "positive" | "attention" = "neutral";
  if (spamDelta <= -2) {
    spamInterpretation = "Повторяемость одних и тех же основ уменьшилась (убедитесь, что ключевые термины не заменены некорректными синонимами).";
    spamTone = "positive";
  } else if (spamDelta >= 3) {
    spamInterpretation =
      toolUsed === "academic_style"
        ? "Частота повторов немного выросла — для научных текстов это допустимо при удержании точных терминов."
        : "Заспамленность выросла — имеет смысл заменить часть повторяющихся общеупотребительных слов.";
    spamTone = toolUsed === "deduplicate" ? "attention" : "neutral";
  }

  // Lexical diversity interpretation
  let diversityInterpretation = "Словарное разнообразие осталось на том же уровне.";
  let diversityTone: "neutral" | "positive" | "attention" = "neutral";
  if (diversityDelta >= 2) {
    diversityInterpretation = "Словарь стал разнообразнее за счёт замены повторяющихся общеупотребительных слов.";
    diversityTone = "positive";
  } else if (diversityDelta <= -3) {
    diversityInterpretation = "Доля уникальных основ снизилась — проверьте, не появились ли однотипные формулировки.";
    diversityTone = "attention";
  }

  // Sentence rhythm & cliches
  let rhythmInterpretation = "Средняя длина предложений и ритм сохранились.";
  if (Math.abs(avgLenDelta) >= 2) {
    rhythmInterpretation =
      avgLenDelta > 0
        ? "Предложения стали длиннее (сложноподчинённые конструкции характерны для академической прозы)."
        : "Предложения стали короче и динамичнее.";
  }

  const items: MetricsComparisonItem[] = [
    {
      id: "volume",
      label: "Объём (слова / символы)",
      sourceValue: `${source.wordCount} сл. · ${source.charCount} зн.`,
      editedValue: `${edited.wordCount} сл. · ${edited.charCount} зн.`,
      deltaLabel: `${formatSigned(wordDelta, " сл.")} (${formatSigned(charDelta, " зн.")})`,
      interpretation: volumeInterpretation,
      tone: volumeTone,
    },
    {
      id: "water",
      label: "Водность",
      sourceValue: `${source.waterPercent}%`,
      editedValue: `${edited.waterPercent}%`,
      deltaLabel: formatSigned(waterDelta, "%"),
      interpretation: waterInterpretation,
      tone: waterTone,
    },
    {
      id: "spam",
      label: "Заспамленность (повторы)",
      sourceValue: `${source.spamPercent}%`,
      editedValue: `${edited.spamPercent}%`,
      deltaLabel: formatSigned(spamDelta, "%"),
      interpretation: spamInterpretation,
      tone: spamTone,
    },
    {
      id: "diversity",
      label: "Разнообразие словаря",
      sourceValue: `${source.lexicalDiversityPercent}%`,
      editedValue: `${edited.lexicalDiversityPercent}%`,
      deltaLabel: formatSigned(diversityDelta, "%"),
      interpretation: diversityInterpretation,
      tone: diversityTone,
    },
    {
      id: "rhythm",
      label: "Средняя длина и разброс",
      sourceValue: `${source.avgSentenceLength} сл. (±${source.sentenceLengthStdDev})`,
      editedValue: `${edited.avgSentenceLength} сл. (±${edited.sentenceLengthStdDev})`,
      deltaLabel: formatSigned(avgLenDelta, " сл."),
      interpretation: rhythmInterpretation,
      tone: "neutral",
    },
    {
      id: "cliches",
      label: "Шаблонные связки",
      sourceValue: `${source.clichesFound.length}`,
      editedValue: `${edited.clichesFound.length}`,
      deltaLabel: formatSigned(clichesDelta),
      interpretation:
        clichesDelta < 0
          ? "Количество типовых вводных штампов сократилось."
          : clichesDelta > 0
            ? "Появились дополнительные вводные конструкции — проверьте их уместность."
            : "Количество шаблонных связок не изменилось.",
      tone: clichesDelta < 0 ? "positive" : clichesDelta > 0 ? "attention" : "neutral",
    },
  ];

  const summaryParts: string[] = [];
  if (spamDelta <= -2) summaryParts.push("снизилась частота повторов");
  if (waterDelta <= -1.5) summaryParts.push("уменьшилась доля стоп-слов");
  if (diversityDelta >= 2) summaryParts.push("выросло лексическое разнообразие");
  if (clichesDelta < 0) summaryParts.push("убраны шаблонные связки");

  const contextualSummary =
    summaryParts.length > 0
      ? `После обработки (${category}) зафиксированы следующие сдвиги: ${summaryParts.join(", ")}. Окончательную уместность правок оценивайте с опорой на смысл работы и сохранность терминов.`
      : `Формальные показатели изменились умеренно относительно исходника (${category}). Сдвиг метрик не означает автоматического улучшения или ухудшения качества — ориентируйтесь на точность аргументации и стиль.`;

  return { items, contextualSummary };
}

