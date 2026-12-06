import assert from "node:assert/strict";
import test from "node:test";
import type { EditorialIssue } from "../types/textology";
import {
  applyEditorialIssueSuggestion,
  isValidEditorialIssueRange,
  locateUniqueEditorialIssues,
  normalizeEditorialIssuesForText,
} from "./editorialIssues";

test("maps exact Russian issue quotes to unique UTF-16 ranges", () => {
  const text = "\n  Студенты изучает данные. Результаты представлены.";
  const issues = locateUniqueEditorialIssues(text, [
    {
      category: "grammar",
      quote: "Студенты изучает данные.",
      explanation: "Сказуемое не согласовано с подлежащим.",
      suggestion: "Студенты изучают данные.",
    },
    {
      category: "style",
      quote: "Результаты представлены.",
      explanation: "Формулировку можно сделать конкретнее.",
      suggestion: "",
    },
  ]);

  assert.equal(issues.length, 2);
  assert.equal(text.slice(issues[0].start, issues[0].end), issues[0].quote);
  assert.equal(text.slice(issues[1].start, issues[1].end), issues[1].quote);
  assert.equal(issues[0].start, 3);
});

test("does not map missing, ambiguous, malformed, or oversized quotes", () => {
  const text = "Эта фраза повторяется. Эта фраза повторяется.";
  const issues = locateUniqueEditorialIssues(text, [
    { category: "style", quote: "Отсутствующая фраза", explanation: "Не найдено" },
    { category: "style", quote: "Эта фраза повторяется.", explanation: "Повтор" },
    { category: "unknown", quote: "Эта фраза повторяется.", explanation: "Категория" },
    { category: "grammar", quote: "коротко", explanation: "" },
    { category: "grammar", quote: "x".repeat(601), explanation: "Слишком длинно" },
  ]);

  assert.deepEqual(issues, []);
});

test("maps repeated quotes only when exact adjacent context disambiguates each occurrence", () => {
  const text = "В настоящее время система работает. В настоящее время метод проверен.";
  const issues = locateUniqueEditorialIssues(text, [
    {
      category: "repetition",
      quote: "В настоящее время",
      explanation: "Одинаковая вводная конструкция повторяется.",
      context_after: " система работает.",
    },
    {
      category: "repetition",
      quote: "В настоящее время",
      explanation: "Одинаковая вводная конструкция повторяется.",
      context_before: ". ",
      context_after: " метод проверен.",
    },
  ]);

  assert.equal(issues.length, 2);
  assert.equal(text.slice(issues[0].start, issues[0].end), "В настоящее время");
  assert.equal(text.slice(issues[1].start, issues[1].end), "В настоящее время");
  assert.ok(issues[0].start < issues[1].start);
});

test("does not accept incorrect context for a repeated quote", () => {
  const issues = locateUniqueEditorialIssues("Повтор. Повтор.", [
    {
      category: "repetition",
      quote: "Повтор",
      explanation: "Повтор.",
      context_after: " отсутствует",
    },
  ]);
  assert.deepEqual(issues, []);
});

test("normalizes exact API ranges and safely remaps legacy quote-only issues", () => {
  const text = "Первая фраза. Повтор. Повтор.";
  const normalized = normalizeEditorialIssuesForText(text, [
    {
      id: "valid-second-repeat",
      category: "repetition",
      quote: "Повтор",
      explanation: "Повторяющийся фрагмент.",
      suggestion: "",
      start: text.lastIndexOf("Повтор"),
      end: text.lastIndexOf("Повтор") + "Повтор".length,
    },
    {
      category: "grammar",
      quote: "Первая фраза.",
      explanation: "Legacy API без координат.",
      suggestion: "",
    },
    {
      category: "style",
      quote: "Не найдено",
      explanation: "Не должно получить диапазон.",
      suggestion: "",
      start: 0,
      end: 9,
    },
  ]);

  assert.deepEqual(
    normalized.map((issue) => [issue.category, issue.start, issue.end]),
    [
      ["grammar", 0, "Первая фраза.".length],
      [
        "repetition",
        text.lastIndexOf("Повтор"),
        text.lastIndexOf("Повтор") + "Повтор".length,
      ],
    ]
  );
});

test("validates ranges and only builds an explicit, exact replacement", () => {
  const text = "В исследовании представлены результаты.";
  const issue = locateUniqueEditorialIssues(text, [
    {
      category: "style",
      quote: "представлены результаты",
      explanation: "Можно использовать более точный глагол.",
      suggestion: "получены результаты",
    },
  ])[0];

  assert.ok(isValidEditorialIssueRange(text, issue));
  assert.equal(
    applyEditorialIssueSuggestion(text, issue),
    "В исследовании получены результаты."
  );
  assert.equal(text, "В исследовании представлены результаты.");
  const updatedText = applyEditorialIssueSuggestion(text, issue);
  const refreshed = locateUniqueEditorialIssues(updatedText || "", [
    {
      category: "punctuation",
      quote: "получены результаты",
      explanation: "Точное замечание после изменения.",
      suggestion: "",
    },
  ]);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].start, "В исследовании ".length);
  assert.equal(applyEditorialIssueSuggestion(text, { ...issue, start: -1 }), null);
  assert.equal(
    applyEditorialIssueSuggestion(text, { ...issue, suggestion: "" }),
    null
  );
});
