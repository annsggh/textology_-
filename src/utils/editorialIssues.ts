import type {
  EditorialIssue,
  EditorialIssueCategory,
  EditorialIssueSeverity,
} from "../types/textology";

export interface EditorialIssueCandidate {
  category?: unknown;
  severity?: unknown;
  quote?: unknown;
  explanation?: unknown;
  suggestion?: unknown;
  context_before?: unknown;
  context_after?: unknown;
}

const VALID_CATEGORIES = new Set<EditorialIssueCategory>([
  "spelling",
  "punctuation",
  "grammar",
  "style",
  "repetition",
  "boilerplate",
  "logic",
  "clarity",
]);
const VALID_SEVERITIES = new Set<EditorialIssueSeverity>(["low", "medium", "high"]);

export function locateUniqueEditorialIssues(
  sourceText: string,
  candidates: unknown
): EditorialIssue[] {
  if (!Array.isArray(candidates) || !sourceText) return [];

  const issues: EditorialIssue[] = [];
  const seen = new Set<string>();

  for (const candidate of (candidates as EditorialIssueCandidate[]).slice(0, 100)) {
    if (
      !candidate ||
      typeof candidate.category !== "string" ||
      !VALID_CATEGORIES.has(candidate.category as EditorialIssueCategory) ||
      typeof candidate.quote !== "string" ||
      typeof candidate.explanation !== "string" ||
      !candidate.explanation.trim()
    ) {
      continue;
    }

    const quote = candidate.quote.trim();
    if (!quote || quote.length > 600) continue;

    const contextBefore =
      typeof candidate.context_before === "string" ? candidate.context_before : "";
    const contextAfter =
      typeof candidate.context_after === "string" ? candidate.context_after : "";
    if (contextBefore.length > 120 || contextAfter.length > 120) continue;

    const matchingStarts: number[] = [];
    let searchFrom = 0;
    while (true) {
      const match = sourceText.indexOf(quote, searchFrom);
      if (match < 0) break;
      const matchesBefore =
        !contextBefore ||
        sourceText.slice(Math.max(0, match - contextBefore.length), match) === contextBefore;
      const matchesAfter =
        !contextAfter ||
        sourceText.slice(match + quote.length, match + quote.length + contextAfter.length) ===
          contextAfter;
      if (matchesBefore && matchesAfter) matchingStarts.push(match);
      searchFrom = match + 1;
    }

    if (matchingStarts.length !== 1) continue;

    const category = candidate.category as EditorialIssueCategory;
    const start = matchingStarts[0];
    const end = start + quote.length;
    const id = `${category}:${start}:${end}`;
    if (seen.has(id)) continue;
    seen.add(id);

    issues.push({
      id,
      category,
      severity: VALID_SEVERITIES.has(candidate.severity as EditorialIssueSeverity)
        ? (candidate.severity as EditorialIssueSeverity)
        : undefined,
      quote,
      explanation: candidate.explanation.trim(),
      suggestion: typeof candidate.suggestion === "string" ? candidate.suggestion.trim() : "",
      start,
      end,
    });
  }

  return issues.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function normalizeEditorialIssuesForText(
  sourceText: string,
  candidates: unknown
): EditorialIssue[] {
  if (!Array.isArray(candidates) || !sourceText) return [];

  const coordinateBound: EditorialIssue[] = [];
  const unresolved: unknown[] = [];

  for (const candidate of candidates as Array<EditorialIssueCandidate & {
    id?: unknown;
    start?: unknown;
    end?: unknown;
  }>) {
    const quote = typeof candidate?.quote === "string" ? candidate.quote : "";
    const category =
      typeof candidate?.category === "string" &&
      VALID_CATEGORIES.has(candidate.category as EditorialIssueCategory)
        ? (candidate.category as EditorialIssueCategory)
        : null;
    const hasExactRange =
      Number.isInteger(candidate?.start) &&
      Number.isInteger(candidate?.end) &&
      typeof candidate.start === "number" &&
      typeof candidate.end === "number" &&
      candidate.start >= 0 &&
      candidate.end > candidate.start &&
      candidate.end <= sourceText.length &&
      sourceText.slice(candidate.start, candidate.end) === quote;

    if (
      category &&
      hasExactRange &&
      typeof candidate.explanation === "string" &&
      candidate.explanation.trim()
    ) {
      const start = candidate.start as number;
      const end = candidate.end as number;
      coordinateBound.push({
        id: typeof candidate.id === "string" ? candidate.id : `${category}:${start}:${end}`,
        category,
        severity: VALID_SEVERITIES.has(candidate.severity as EditorialIssueSeverity)
          ? (candidate.severity as EditorialIssueSeverity)
          : undefined,
        quote,
        explanation: candidate.explanation.trim(),
        suggestion: typeof candidate.suggestion === "string" ? candidate.suggestion.trim() : "",
        start,
        end,
      });
    } else {
      unresolved.push(candidate);
    }
  }

  const exactQuoteBound = locateUniqueEditorialIssues(sourceText, unresolved);
  const unique = new Map<string, EditorialIssue>();
  for (const issue of [...coordinateBound, ...exactQuoteBound]) {
    unique.set(`${issue.category}:${issue.start}:${issue.end}`, issue);
  }
  return [...unique.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function isValidEditorialIssueRange(text: string, issue: EditorialIssue): boolean {
  return (
    Number.isInteger(issue.start) &&
    Number.isInteger(issue.end) &&
    issue.start >= 0 &&
    issue.end > issue.start &&
    issue.end <= text.length &&
    text.slice(issue.start, issue.end) === issue.quote
  );
}

export function applyEditorialIssueSuggestion(
  text: string,
  issue: EditorialIssue
): string | null {
  if (!issue.suggestion || !isValidEditorialIssueRange(text, issue)) return null;
  return `${text.slice(0, issue.start)}${issue.suggestion}${text.slice(issue.end)}`;
}
