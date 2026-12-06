export type ChunkKind = "prose" | "heading_and_prose" | "table" | "bibliography";

export interface PlannedChunk {
  index: number;
  kind: ChunkKind;
  sectionPath: string;
  sourceText: string;
  separatorAfter: string;
}

export interface DocumentPlan {
  chunks: PlannedChunk[];
  glossary: string[];
  totalSourceChars: number;
}

const DEFAULT_TARGET_CHARS = Number(process.env.AI_CHUNK_TARGET_CHARS) || 6500;
const DEFAULT_MAX_CHARS = Number(process.env.AI_CHUNK_MAX_CHARS) || 9000;

const MAJOR_HEADING_RE =
  /^(?:#{1,4}\s+.+|(?:ГЛАВА|Глава)\s+[0-9IVX]+(?:[.\s:—–-].*)?|(?:ВВЕДЕНИЕ|ЗАКЛЮЧЕНИЕ|АННОТАЦИЯ|РЕФЕРАТ|СОДЕРЖАНИЕ|ОГЛАВЛЕНИЕ|ПРИЛОЖЕНИЕ(?:\s+[А-ЯA-Z0-9]+)?)|(?:СПИСОК\s+(?:ИСПОЛЬЗОВАННЫХ\s+ИСТОЧНИКОВ|ИСПОЛЬЗОВАННОЙ\s+ЛИТЕРАТУРЫ|ЛИТЕРАТУРЫ|ИСТОЧНИКОВ)|БИБЛИОГРАФИЧЕСКИЙ\s+СПИСОК))(?:\s*)$/i;

const SECTION_HEADING_RE =
  /^(?:\d+(?:\.\d+){0,3}\.?\s+[А-ЯЁA-Z][^\n]{2,140})$/;

const BIBLIOGRAPHY_START_RE =
  /^(?:#{1,3}\s+)?(?:СПИСОК\s+(?:ИСПОЛЬЗОВАННЫХ\s+ИСТОЧНИКОВ(?:\s+И\s+ЛИТЕРАТУРЫ)?|ИСПОЛЬЗОВАННОЙ\s+ЛИТЕРАТУРЫ|ЛИТЕРАТУРЫ|ИСТОЧНИКОВ)|БИБЛИОГРАФИЧЕСКИЙ\s+СПИСОК)(?=\s|$|[.:])/i;

const APPENDIX_START_RE = /^(?:#{1,3}\s+)?ПРИЛОЖЕНИЕ(?:\s+[А-ЯЁA-Z0-9]+)?(?=\s|$|[.:])/i;

function isHeadingLine(line: string): { isHeading: boolean; isMajor: boolean } {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 180) {
    return { isHeading: false, isMajor: false };
  }
  if (MAJOR_HEADING_RE.test(trimmed)) {
    return { isHeading: true, isMajor: true };
  }
  if (SECTION_HEADING_RE.test(trimmed) && !/[.!?;]$/.test(trimmed)) {
    return { isHeading: true, isMajor: false };
  }
  return { isHeading: false, isMajor: false };
}

function isTableBlock(paragraph: string): boolean {
  const lines = paragraph.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return false;
  const pipeLines = lines.filter((l) => (l.match(/\|/g) || []).length >= 2).length;
  const tabLines = lines.filter((l) => l.includes("\t")).length;
  if (pipeLines >= 2 || tabLines >= 2) return true;
  if (/^Таблица\s+\d+(?:\.\d+)?/i.test(lines[0].trim()) && lines.length >= 2) {
    return tabLines >= 1 || pipeLines >= 1;
  }
  return false;
}

interface RawParagraph {
  text: string;
  separatorAfter: string;
  isMajorHeading: boolean;
  isHeading: boolean;
  isBibliographyHeader: boolean;
  isAppendixHeader: boolean;
  isTable: boolean;
}

function splitIntoParagraphsPreservingSeparators(text: string): RawParagraph[] {
  // Split on blank lines (\r?\n\s*\r?\n+) first to keep exact separators
  const blocks: RawParagraph[] = [];
  const re = /\r?\n[ \t]*\r?\n+/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushBlock = (raw: string, sep: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (blocks.length > 0) {
        blocks[blocks.length - 1].separatorAfter += raw + sep;
      }
      return;
    }

    const firstLine = trimmed.split(/\r?\n/)[0].trim();
    const headingInfo = trimmed.includes("\n")
      ? isHeadingLine(firstLine)
      : isHeadingLine(trimmed);

    blocks.push({
      text: raw,
      separatorAfter: sep,
      isMajorHeading: headingInfo.isMajor,
      isHeading: headingInfo.isHeading,
      isBibliographyHeader: BIBLIOGRAPHY_START_RE.test(firstLine),
      isAppendixHeader: APPENDIX_START_RE.test(firstLine),
      isTable: isTableBlock(trimmed),
    });
  };

  while ((match = re.exec(text)) !== null) {
    const segment = text.slice(lastIndex, match.index);
    pushBlock(segment, match[0]);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    pushBlock(text.slice(lastIndex), "");
  }

  // Fallback: if the whole document has single \n newlines and few \n\n breaks (some PDF/Word pastes),
  // split oversized single-newline blocks cleanly at line breaks.
  const refined: RawParagraph[] = [];
  for (const b of blocks) {
    if (b.text.length <= DEFAULT_MAX_CHARS || b.isTable) {
      refined.push(b);
      continue;
    }

    const lines = b.text.split(/(\r?\n)/);
    let current = "";
    for (let i = 0; i < lines.length; i += 2) {
      const line = lines[i] ?? "";
      const nl = lines[i + 1] ?? "";
      if (current && current.length + line.length + nl.length > DEFAULT_TARGET_CHARS) {
        const headingInfo = isHeadingLine(current.split(/\r?\n/)[0] || "");
        refined.push({
          text: current,
          separatorAfter: "",
          isMajorHeading: headingInfo.isMajor,
          isHeading: headingInfo.isHeading,
          isBibliographyHeader: BIBLIOGRAPHY_START_RE.test(current.trim()),
          isAppendixHeader: APPENDIX_START_RE.test(current.trim()),
          isTable: isTableBlock(current),
        });
        current = line + nl;
      } else {
        current += line + nl;
      }
    }
    if (current) {
      const headingInfo = isHeadingLine(current.split(/\r?\n/)[0] || "");
      refined.push({
        text: current,
        separatorAfter: b.separatorAfter,
        isMajorHeading: headingInfo.isMajor,
        isHeading: headingInfo.isHeading,
        isBibliographyHeader: BIBLIOGRAPHY_START_RE.test(current.trim()),
        isAppendixHeader: APPENDIX_START_RE.test(current.trim()),
        isTable: isTableBlock(current),
      });
    }
  }

  return refined;
}

function splitLongParagraphBySentences(
  text: string,
  separatorAfter: string,
  maxChars: number
): Array<{ text: string; separatorAfter: string }> {
  if (text.length <= maxChars) {
    return [{ text, separatorAfter }];
  }

  const parts: Array<{ text: string; separatorAfter: string }> = [];
  // Match sentence boundaries keeping trailing whitespace inside the separator
  const sentenceRe = /[^.!?…\n]+(?:[.!?…]+|$)(\s*)/g;
  let current = "";
  let currentSep = "";
  let match: RegExpExecArray | null;

  while ((match = sentenceRe.exec(text)) !== null) {
    const full = match[0];
    const trailingSpace = match[1] || "";
    const sentenceBody = full.slice(0, full.length - trailingSpace.length);

    if (!sentenceBody && !trailingSpace) break;

    if (current && current.length + currentSep.length + sentenceBody.length > maxChars) {
      parts.push({ text: current, separatorAfter: currentSep });
      current = sentenceBody;
      currentSep = trailingSpace;
    } else {
      current += currentSep + sentenceBody;
      currentSep = trailingSpace;
    }

    // Hard safety split if a single sentence without periods exceeds maxChars
    while (current.length > maxChars) {
      let cut = current.lastIndexOf(" ", maxChars);
      if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
      const head = current.slice(0, cut);
      const sep = current[cut] === " " ? " " : "";
      parts.push({ text: head, separatorAfter: sep });
      current = current.slice(cut + sep.length);
    }
  }

  if (current) {
    parts.push({ text: current, separatorAfter: currentSep + separatorAfter });
  } else if (parts.length > 0 && separatorAfter) {
    parts[parts.length - 1].separatorAfter += separatorAfter;
  }

  return parts.length > 0 ? parts : [{ text, separatorAfter }];
}

export function extractDocumentGlossary(text: string, maxItems = 35): string[] {
  const counts = new Map<string, number>();

  const addMatch = (raw: string, weight = 1) => {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (clean.length < 2 || clean.length > 60) return;
    counts.set(clean, (counts.get(clean) || 0) + weight);
  };

  // Uppercase abbreviations & acronyms (ГОСТ, ВКР, ЭВМ, ERP, KPI, ИИ, РАН)
  const acronyms = text.match(
    /(?<![А-Яа-яЁёA-Za-z0-9_])[А-ЯЁA-Z]{2,}(?:-\d+)?(?![А-Яа-яЁёA-Za-z0-9_])/g
  );
  if (acronyms) {
    for (const a of acronyms) {
      if (!/^[IVX]+$/.test(a)) addMatch(a, 2);
    }
  }

  // Numbered tables, figures, formulas, standards
  const refs = text.match(/(?:Таблица|Табл\.|Рисунок|Рис\.|ГОСТ|ФЗ)\s+[А-Яа-яA-Za-z0-9.\-–]+/gi);
  if (refs) {
    for (const r of refs) addMatch(r, 2);
  }

  // Names with initials (Иванов И. И., А. С. Пушкин)
  const names = text.match(
    /(?<![А-Яа-яЁёA-Za-z0-9_])[А-ЯA-ZЁ][а-яa-zё-]{2,}\s+[А-ЯA-ZЁ]\.(?:\s?[А-ЯA-ZЁ]\.)?/g
  );
  if (names) {
    for (const n of names) addMatch(n, 2);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxItems)
    .map(([term]) => term);
}

export function planDocumentChunks(
  text: string,
  options?: { targetChars?: number; maxChars?: number }
): DocumentPlan {
  const targetChars = Math.max(2500, options?.targetChars || DEFAULT_TARGET_CHARS);
  const maxChars = Math.max(targetChars + 1500, options?.maxChars || DEFAULT_MAX_CHARS);

  const rawParagraphs = splitIntoParagraphsPreservingSeparators(text);
  const chunks: PlannedChunk[] = [];

  let currentSection = "Основной текст";
  let inBibliography = false;

  let bufferText = "";
  let bufferSep = "";
  let bufferHasHeading = false;
  let bufferIsTable = false;
  let bufferIsBib = false;

  const flushBuffer = () => {
    if (!bufferText) return;
    const kind: ChunkKind = bufferIsBib
      ? "bibliography"
      : bufferIsTable
        ? "table"
        : bufferHasHeading
          ? "heading_and_prose"
          : "prose";

    chunks.push({
      index: chunks.length,
      kind,
      sectionPath: currentSection,
      sourceText: bufferText,
      separatorAfter: bufferSep,
    });
    bufferText = "";
    bufferSep = "";
    bufferHasHeading = false;
    bufferIsTable = false;
    bufferIsBib = false;
  };

  for (const para of rawParagraphs) {
    const trimmed = para.text.trim();
    if (!trimmed) continue;

    if (para.isBibliographyHeader) {
      flushBuffer();
      inBibliography = true;
      currentSection = trimmed.split(/\r?\n/)[0].slice(0, 120);
    } else if (para.isAppendixHeader) {
      flushBuffer();
      inBibliography = false;
      currentSection = trimmed.split(/\r?\n/)[0].slice(0, 120);
    } else if (para.isMajorHeading) {
      if (bufferText.length >= 1200 || inBibliography !== bufferIsBib) {
        flushBuffer();
      }
      inBibliography = false;
      currentSection = trimmed.split(/\r?\n/)[0].slice(0, 120);
    } else if (para.isHeading && bufferText.length >= Math.floor(targetChars * 0.55)) {
      flushBuffer();
      currentSection = trimmed.split(/\r?\n/)[0].slice(0, 120);
    } else if (para.isHeading) {
      currentSection = trimmed.split(/\r?\n/)[0].slice(0, 120);
    }

    // Handle single paragraph or table larger than maxChars
    if (para.text.length > maxChars) {
      flushBuffer();
      const subParts = splitLongParagraphBySentences(
        para.text,
        para.separatorAfter,
        targetChars
      );
      for (const sub of subParts) {
        chunks.push({
          index: chunks.length,
          kind: inBibliography ? "bibliography" : para.isTable ? "table" : "prose",
          sectionPath: currentSection,
          sourceText: sub.text,
          separatorAfter: sub.separatorAfter,
        });
      }
      continue;
    }

    const projectedLength = bufferText.length + bufferSep.length + para.text.length;
    const typeChanged =
      bufferText.length > 0 &&
      (inBibliography !== bufferIsBib || (para.isTable && projectedLength > targetChars));

    if (bufferText && (typeChanged || projectedLength > maxChars || (bufferText.length >= targetChars && !para.isTable))) {
      flushBuffer();
    }

    if (!bufferText) {
      bufferText = para.text;
      bufferSep = para.separatorAfter;
      bufferHasHeading = para.isHeading;
      bufferIsTable = para.isTable;
      bufferIsBib = inBibliography;
    } else {
      bufferText += bufferSep + para.text;
      bufferSep = para.separatorAfter;
      if (para.isHeading) bufferHasHeading = true;
      if (para.isTable) bufferIsTable = true;
    }
  }

  flushBuffer();

  return {
    chunks,
    glossary: extractDocumentGlossary(text),
    totalSourceChars: text.length,
  };
}
