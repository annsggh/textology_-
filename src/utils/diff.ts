export type DiffKind = "equal" | "removed" | "added" | "modified";

export interface DiffSegment {
  kind: DiffKind;
  text: string;
}

export interface DiffBlock {
  index: number;
  hasChanges: boolean;
  leftSegments: DiffSegment[];
  rightSegments: DiffSegment[];
}

export interface ComparisonDiffResult {
  blocks: DiffBlock[];
  leftSegments: DiffSegment[];
  rightSegments: DiffSegment[];
  stats: {
    addedWords: number;
    removedWords: number;
    modifiedBlocks: number;
    totalBlocks: number;
    changedBlocks: number;
  };
}

function tokenizeWordsAndSpaces(text: string): string[] {
  if (!text) return [];
  return text.match(/\S+|\s+/g) || [];
}

function isWhitespace(token: string): boolean {
  return /^\s+$/.test(token);
}

interface RawOp {
  type: "equal" | "delete" | "insert";
  tokens: string[];
}

function computeLcsRaw(a: string[], b: string[]): RawOp[] {
  const n = a.length;
  const m = b.length;

  let start = 0;
  while (start < n && start < m && a[start] === b[start]) {
    start++;
  }
  let endA = n - 1;
  let endB = m - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const ops: RawOp[] = [];
  if (start > 0) {
    ops.push({ type: "equal", tokens: a.slice(0, start) });
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const mn = midA.length;
  const mm = midB.length;

  if (mn === 0 && mm > 0) {
    ops.push({ type: "insert", tokens: midB });
  } else if (mm === 0 && mn > 0) {
    ops.push({ type: "delete", tokens: midA });
  } else if (mn > 0 && mm > 0) {
    // Guard against huge DP allocation on edge inputs
    if (mn * mm > 900_000) {
      ops.push({ type: "delete", tokens: midA });
      ops.push({ type: "insert", tokens: midB });
    } else {
      const width = mm + 1;
      const dp = new Uint32Array((mn + 1) * width);
      for (let i = mn - 1; i >= 0; i--) {
        const rowOffset = i * width;
        const nextRowOffset = (i + 1) * width;
        for (let j = mm - 1; j >= 0; j--) {
          if (midA[i] === midB[j]) {
            dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
          } else {
            const down = dp[nextRowOffset + j];
            const right = dp[rowOffset + j + 1];
            dp[rowOffset + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      const midOps: Array<{ type: "equal" | "delete" | "insert"; token: string }> = [];
      while (i < mn && j < mm) {
        if (midA[i] === midB[j]) {
          midOps.push({ type: "equal", token: midA[i] });
          i++;
          j++;
        } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
          midOps.push({ type: "delete", token: midA[i] });
          i++;
        } else {
          midOps.push({ type: "insert", token: midB[j] });
          j++;
        }
      }
      while (i < mn) {
        midOps.push({ type: "delete", token: midA[i++] });
      }
      while (j < mm) {
        midOps.push({ type: "insert", token: midB[j++] });
      }

      for (const item of midOps) {
        const last = ops[ops.length - 1];
        if (last && last.type === item.type) {
          last.tokens.push(item.token);
        } else {
          ops.push({ type: item.type, tokens: [item.token] });
        }
      }
    }
  }

  if (endA < n - 1) {
    const suffix = a.slice(endA + 1);
    const last = ops[ops.length - 1];
    if (last && last.type === "equal") {
      last.tokens.push(...suffix);
    } else {
      ops.push({ type: "equal", tokens: suffix });
    }
  }

  return ops;
}

function diffParagraphPair(
  leftText: string,
  rightText: string
): {
  leftSegments: DiffSegment[];
  rightSegments: DiffSegment[];
  addedWords: number;
  removedWords: number;
  modifiedBlocks: number;
} {
  if (leftText === rightText) {
    return {
      leftSegments: leftText ? [{ kind: "equal", text: leftText }] : [],
      rightSegments: rightText ? [{ kind: "equal", text: rightText }] : [],
      addedWords: 0,
      removedWords: 0,
      modifiedBlocks: 0,
    };
  }

  const tokensA = tokenizeWordsAndSpaces(leftText);
  const tokensB = tokenizeWordsAndSpaces(rightText);

  let rawOps: RawOp[];
  if (tokensA.length * tokensB.length > 450_000) {
    const sentA = leftText.match(/[^.!?\n]+[.!?\n]*/g) || [leftText];
    const sentB = rightText.match(/[^.!?\n]+[.!?\n]*/g) || [rightText];
    rawOps = computeLcsRaw(sentA, sentB);
  } else {
    rawOps = computeLcsRaw(tokensA, tokensB);
  }

  const leftSegments: DiffSegment[] = [];
  const rightSegments: DiffSegment[] = [];
  let addedWords = 0;
  let removedWords = 0;
  let modifiedBlocks = 0;

  let idx = 0;
  while (idx < rawOps.length) {
    const cur = rawOps[idx];
    const next = rawOps[idx + 1];

    if (cur.type === "equal") {
      const text = cur.tokens.join("");
      leftSegments.push({ kind: "equal", text });
      rightSegments.push({ kind: "equal", text });
      idx++;
      continue;
    }

    if (
      next &&
      ((cur.type === "delete" && next.type === "insert") ||
        (cur.type === "insert" && next.type === "delete"))
    ) {
      const delTokens = cur.type === "delete" ? cur.tokens : next.tokens;
      const insTokens = cur.type === "insert" ? cur.tokens : next.tokens;

      const delHasWord = delTokens.some((t) => !isWhitespace(t));
      const insHasWord = insTokens.some((t) => !isWhitespace(t));

      if (delHasWord && insHasWord) {
        modifiedBlocks++;
        removedWords += delTokens.filter((t) => !isWhitespace(t)).length;
        addedWords += insTokens.filter((t) => !isWhitespace(t)).length;
        leftSegments.push({ kind: "modified", text: delTokens.join("") });
        rightSegments.push({ kind: "modified", text: insTokens.join("") });
      } else {
        if (delHasWord) {
          removedWords += delTokens.filter((t) => !isWhitespace(t)).length;
          leftSegments.push({ kind: "removed", text: delTokens.join("") });
        } else {
          leftSegments.push({ kind: "equal", text: delTokens.join("") });
        }
        if (insHasWord) {
          addedWords += insTokens.filter((t) => !isWhitespace(t)).length;
          rightSegments.push({ kind: "added", text: insTokens.join("") });
        } else {
          rightSegments.push({ kind: "equal", text: insTokens.join("") });
        }
      }
      idx += 2;
      continue;
    }

    if (cur.type === "delete") {
      const hasWord = cur.tokens.some((t) => !isWhitespace(t));
      if (hasWord) {
        removedWords += cur.tokens.filter((t) => !isWhitespace(t)).length;
        leftSegments.push({ kind: "removed", text: cur.tokens.join("") });
      } else {
        leftSegments.push({ kind: "equal", text: cur.tokens.join("") });
      }
      idx++;
      continue;
    }

    if (cur.type === "insert") {
      const hasWord = cur.tokens.some((t) => !isWhitespace(t));
      if (hasWord) {
        addedWords += cur.tokens.filter((t) => !isWhitespace(t)).length;
        rightSegments.push({ kind: "added", text: cur.tokens.join("") });
      } else {
        rightSegments.push({ kind: "equal", text: cur.tokens.join("") });
      }
      idx++;
    }
  }

  return { leftSegments, rightSegments, addedWords, removedWords, modifiedBlocks };
}

function splitParagraphBlocks(text: string): string[] {
  if (!text) return [];
  const rawParts = text.split(/\r?\n/);
  const blocks: string[] = [];
  let current = "";
  for (let i = 0; i < rawParts.length; i++) {
    const line = rawParts[i];
    if (line.trim() === "") {
      if (current) {
        blocks.push(current);
        current = "";
      }
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) {
    blocks.push(current);
  }
  return blocks;
}

export function buildComparisonDiff(sourceText: string, editedText: string): ComparisonDiffResult {
  const srcParas = splitParagraphBlocks(sourceText);
  const dstParas = splitParagraphBlocks(editedText);

  const paraOps = computeLcsRaw(srcParas, dstParas);

  const blocks: DiffBlock[] = [];
  let addedWords = 0;
  let removedWords = 0;
  let modifiedBlocks = 0;
  let changedBlocks = 0;

  const pushPair = (left: string, right: string, changed: boolean) => {
    const pair = diffParagraphPair(left, right);
    addedWords += pair.addedWords;
    removedWords += pair.removedWords;
    modifiedBlocks += pair.modifiedBlocks;
    const isChanged = changed || pair.addedWords > 0 || pair.removedWords > 0 || pair.modifiedBlocks > 0;
    if (isChanged) changedBlocks++;
    blocks.push({
      index: blocks.length,
      hasChanges: isChanged,
      leftSegments: pair.leftSegments,
      rightSegments: pair.rightSegments,
    });
  };

  let idx = 0;
  while (idx < paraOps.length) {
    const cur = paraOps[idx];
    const next = paraOps[idx + 1];

    if (cur.type === "equal") {
      for (const p of cur.tokens) {
        pushPair(p, p, false);
      }
      idx++;
      continue;
    }

    if (
      next &&
      ((cur.type === "delete" && next.type === "insert") ||
        (cur.type === "insert" && next.type === "delete"))
    ) {
      const delParas = cur.type === "delete" ? cur.tokens : next.tokens;
      const insParas = cur.type === "insert" ? cur.tokens : next.tokens;
      const maxLen = Math.max(delParas.length, insParas.length);
      for (let k = 0; k < maxLen; k++) {
        const l = delParas[k] ?? "";
        const r = insParas[k] ?? "";
        pushPair(l, r, true);
      }
      idx += 2;
      continue;
    }

    if (cur.type === "delete") {
      for (const p of cur.tokens) {
        pushPair(p, "", true);
      }
      idx++;
      continue;
    }

    if (cur.type === "insert") {
      for (const p of cur.tokens) {
        pushPair("", p, true);
      }
      idx++;
    }
  }

  // Only populate flat segment arrays for moderate docs to avoid huge arrays on 250K+ docs
  const isSmallDoc = sourceText.length + editedText.length <= 40000;
  const leftSegments: DiffSegment[] = [];
  const rightSegments: DiffSegment[] = [];
  if (isSmallDoc) {
    blocks.forEach((b, bIdx) => {
      if (bIdx > 0) {
        if (b.leftSegments.length > 0) leftSegments.push({ kind: "equal", text: "\n\n" });
        if (b.rightSegments.length > 0) rightSegments.push({ kind: "equal", text: "\n\n" });
      }
      leftSegments.push(...b.leftSegments);
      rightSegments.push(...b.rightSegments);
    });
  }

  return {
    blocks,
    leftSegments,
    rightSegments,
    stats: {
      addedWords,
      removedWords,
      modifiedBlocks,
      totalBlocks: blocks.length,
      changedBlocks,
    },
  };
}
