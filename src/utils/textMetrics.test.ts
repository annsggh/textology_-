import assert from "node:assert/strict";
import test from "node:test";
import type { DocumentCategory, ToolId } from "../types/textology";
import { analyzeTextMetrics, compareTextMetrics } from "./textMetrics";

test("compares Russian text metrics as neutral counts, not quality judgments", () => {
  const source = analyzeTextMetrics(
    "В настоящее время исследование рассматривает данные и результаты исследования."
  );
  const edited = analyzeTextMetrics(
    "Исследование рассматривает данные. Результаты представлены в таблице."
  );

  const report = compareTextMetrics(
    source,
    edited,
    "balanced_rewrite" satisfies ToolId,
    "Курсовая работа" satisfies DocumentCategory
  );

  assert.equal(report.items.length, 6);
  assert.ok(report.items.every((item) => item.tone === "neutral"));
  assert.match(report.contextualSummary, /не означает улучшения или ухудшения/);
  assert.equal(report.items.find((item) => item.id === "spam")?.label, "Повторяемость словесных основ");
  assert.match(
    report.items.find((item) => item.id === "cliches")?.interpretation ?? "",
    /не оценивает уместность/
  );
});
