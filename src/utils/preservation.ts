import type { PreservationIssue, PreservationReport } from "../types/textology";

const MAX_DISPLAY_MISSING = 25;

export function countWords(text: string): number {
  let count = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const isSpace =
      code === 32 ||
      code === 9 ||
      code === 10 ||
      code === 13 ||
      code === 160 ||
      code === 11 ||
      code === 12;
    if (isSpace) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      count++;
    }
  }
  return count;
}

export function countChars(text: string): number {
  return text.length;
}

export function parseProtectedFragments(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function capMissingItems(items: string[]): string[] {
  if (items.length <= MAX_DISPLAY_MISSING) return items;
  return [
    ...items.slice(0, MAX_DISPLAY_MISSING),
    `... и ещё ${items.length - MAX_DISPLAY_MISSING}`,
  ];
}

function diffMultiset(sourceItems: string[], editedItems: string[]): string[] {
  const editedCounts = new Map<string, number>();
  for (const item of editedItems) {
    const key = normalizeSpace(item);
    editedCounts.set(key, (editedCounts.get(key) || 0) + 1);
  }

  const missing: string[] = [];
  const seenMissing = new Set<string>();
  for (const item of sourceItems) {
    const key = normalizeSpace(item);
    const remaining = editedCounts.get(key) || 0;
    if (remaining > 0) {
      editedCounts.set(key, remaining - 1);
    } else if (!seenMissing.has(key)) {
      seenMissing.add(key);
      missing.push(item);
    }
  }
  return missing;
}

function extractDates(text: string): string[] {
  const patterns = [
    /(?<![А-Яа-яЁёA-Za-z0-9_])\d{1,2}\.\d{1,2}\.\d{2,4}(?![А-Яа-яЁёA-Za-z0-9_])/g,
    /(?<![А-Яа-яЁёA-Za-z0-9_])(1\d{3}|20\d{2})\s?(?:г\.|гг\.|года|году)?(?![А-Яа-яЁёA-Za-z0-9_])/g,
    /(?<![А-Яа-яЁёA-Za-z0-9_])[IVX]{1,5}\s?(?:в\.|вв\.|век[а-я]*)(?![А-Яа-яЁёA-Za-z0-9_])/g,
  ];
  const found: string[] = [];
  for (const re of patterns) {
    const matches = text.match(re);
    if (matches) {
      for (const m of matches) {
        found.push(m.trim());
      }
    }
  }
  return found;
}

function extractNumbers(text: string): string[] {
  const matches = text.match(/(?<![А-Яа-яA-Za-z])\d+(?:[.,]\d+)?(?:\s?%|°)?(?![А-Яа-яA-Za-z])/g);
  return matches ? matches.map((m) => m.replace(/\s+/g, "")) : [];
}

function extractCitationsAndQuotes(text: string): string[] {
  const found: string[] = [];
  const squareRefs = text.match(/\[[^\]]{1,60}\]/g);
  if (squareRefs) found.push(...squareRefs);

  const parenRefs = text.match(
    /\([А-ЯA-ZЁ][А-Яа-яA-Za-zЁё.\s,-]{1,45},\s*(?:19|20)\d{2}[а-яa-z]?(?:,\s*(?:с\.|p\.|pp\.)\s*\d+(?:[-–]\d+)?)?\)/g
  );
  if (parenRefs) found.push(...parenRefs);

  const guillemets = text.match(/«[^»]{4,180}»/g);
  if (guillemets) found.push(...guillemets);

  const doubleQuotes = text.match(/"[^"]{4,180}"/g);
  if (doubleQuotes) found.push(...doubleQuotes);

  return found;
}

function extractNamesAndInitials(text: string): string[] {
  const found: string[] = [];
  const initialsFirst = text.match(
    /(?<![А-Яа-яЁёA-Za-z0-9_])[А-ЯA-ZЁ]\.\s?(?:[А-ЯA-ZЁ]\.\s?)?[А-ЯA-ZЁ][а-яa-zё-]{2,}(?![А-Яа-яЁёA-Za-z0-9_])/g
  );
  if (initialsFirst) found.push(...initialsFirst);

  const initialsLast = text.match(
    /(?<![А-Яа-яЁёA-Za-z0-9_])[А-ЯA-ZЁ][а-яa-zё-]{2,}\s+[А-ЯA-ZЁ]\.(?:\s?[А-ЯA-ZЁ]\.)?/g
  );
  if (initialsLast) found.push(...initialsLast);

  const midSentenceProper = text.match(
    /(?<=[а-яё,]\s)[А-ЯЁ][а-яё]{2,}(?:\s+[А-ЯЁ][а-яё]{2,})?/g
  );
  if (midSentenceProper) found.push(...midSentenceProper);

  return found;
}

function extractUppercaseTerms(text: string): string[] {
  const found: string[] = [];
  const acronyms = text.match(
    /(?<![А-Яа-яЁёA-Za-z0-9_])[А-ЯЁA-Z]{2,}(?:-\d+)?(?![А-Яа-яЁёA-Za-z0-9_])/g
  );
  if (acronyms) {
    for (const a of acronyms) {
      if (!/^[IVX]+$/.test(a)) {
        found.push(a);
      }
    }
  }
  return found;
}

export function verifyPreservation(
  sourceText: string,
  editedText: string,
  protectedFragments: string[]
): PreservationReport {
  const issues: PreservationIssue[] = [];
  const normalizedEdited = normalizeSpace(editedText);

  if (protectedFragments.length > 0) {
    const missingProtected = protectedFragments.filter((frag) => {
      const normFrag = normalizeSpace(frag);
      return normFrag.length > 0 && !normalizedEdited.includes(normFrag);
    });
    if (missingProtected.length > 0) {
      issues.push({
        category: "protected",
        label: "Защищённые фрагменты («Сохранить без изменений»)",
        missingItems: capMissingItems(missingProtected),
      });
    }
  }

  const srcNumbers = extractNumbers(sourceText);
  const dstNumbers = extractNumbers(editedText);
  const missingNumbers = diffMultiset(srcNumbers, dstNumbers);
  if (missingNumbers.length > 0) {
    issues.push({
      category: "numbers",
      label: "Числа и количественные значения",
      missingItems: capMissingItems(missingNumbers),
    });
  }

  const srcDates = extractDates(sourceText);
  const dstDates = extractDates(editedText);
  const missingDates = diffMultiset(srcDates, dstDates);
  if (missingDates.length > 0) {
    issues.push({
      category: "dates",
      label: "Даты и хронологические указания",
      missingItems: capMissingItems(missingDates),
    });
  }

  const srcNames = extractNamesAndInitials(sourceText);
  const missingNames = srcNames.filter((name) => {
    const norm = normalizeSpace(name);
    return !normalizedEdited.includes(norm);
  });
  const uniqueMissingNames = Array.from(new Set(missingNames));
  if (uniqueMissingNames.length > 0) {
    issues.push({
      category: "names",
      label: "Имена, фамилии и названия",
      missingItems: capMissingItems(uniqueMissingNames),
    });
  }

  const srcCitations = extractCitationsAndQuotes(sourceText);
  const missingCitations = srcCitations.filter(
    (cit) => !normalizedEdited.includes(normalizeSpace(cit))
  );
  const uniqueMissingCitations = Array.from(new Set(missingCitations));
  if (uniqueMissingCitations.length > 0) {
    issues.push({
      category: "citations",
      label: "Ссылки и прямые цитаты",
      missingItems: capMissingItems(uniqueMissingCitations),
    });
  }

  const srcTerms = extractUppercaseTerms(sourceText);
  const dstTerms = extractUppercaseTerms(editedText);
  const missingTerms = diffMultiset(srcTerms, dstTerms);
  if (missingTerms.length > 0) {
    issues.push({
      category: "terms",
      label: "Аббревиатуры и специальные термины",
      missingItems: capMissingItems(missingTerms),
    });
  }

  return {
    hasDiscrepancies: issues.length > 0,
    issues,
    checkedCategories: 6,
  };
}
