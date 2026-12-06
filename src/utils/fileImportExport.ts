import JSZip from "jszip";

export const MAX_UPLOAD_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export type ExportFormat = "txt" | "md" | "docx";

function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return cleaned || "textology-document";
}

function extractParagraphTextFromXmlElement(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const elem = node as Element;
    const localName = elem.localName || elem.nodeName.replace(/^.*:/, "");
    if (localName === "t") {
      parts.push(elem.textContent || "");
      return;
    }
    if (localName === "tab") {
      parts.push("\t");
      return;
    }
    if (localName === "br" || localName === "cr") {
      parts.push("\n");
      return;
    }
    for (let i = 0; i < elem.childNodes.length; i++) {
      walk(elem.childNodes[i]);
    }
  };
  walk(el);
  return parts.join("");
}

function extractTableTextFromXmlElement(tbl: Element): string {
  const rows: string[] = [];
  for (let i = 0; i < tbl.childNodes.length; i++) {
    const rowNode = tbl.childNodes[i];
    if (rowNode.nodeType !== Node.ELEMENT_NODE) continue;
    const rowEl = rowNode as Element;
    const rowLocal = rowEl.localName || rowEl.nodeName.replace(/^.*:/, "");
    if (rowLocal !== "tr") continue;

    const cells: string[] = [];
    for (let j = 0; j < rowEl.childNodes.length; j++) {
      const cellNode = rowEl.childNodes[j];
      if (cellNode.nodeType !== Node.ELEMENT_NODE) continue;
      const cellEl = cellNode as Element;
      const cellLocal = cellEl.localName || cellEl.nodeName.replace(/^.*:/, "");
      if (cellLocal !== "tc") continue;

      const cellParagraphs: string[] = [];
      for (let k = 0; k < cellEl.childNodes.length; k++) {
        const pNode = cellEl.childNodes[k];
        if (pNode.nodeType !== Node.ELEMENT_NODE) continue;
        const pEl = pNode as Element;
        const pLocal = pEl.localName || pEl.nodeName.replace(/^.*:/, "");
        if (pLocal === "p") {
          const pText = extractParagraphTextFromXmlElement(pEl).trim();
          if (pText) cellParagraphs.push(pText);
        }
      }
      cells.push(cellParagraphs.join(" "));
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells.join("\t"));
    }
  }
  return rows.join("\n");
}

async function extractTextFromDocx(buffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new Error("Внутри DOCX не найден файл word/document.xml.");
  }
  const xmlText = await docFile.async("string");
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "application/xml");

  const parserError = xmlDoc.querySelector("parsererror");
  if (parserError) {
    throw new Error("Не удалось разобрать XML-структуру DOCX-документа.");
  }

  const body =
    Array.from(xmlDoc.getElementsByTagName("*")).find(
      (el) => (el.localName || el.nodeName.replace(/^.*:/, "")) === "body"
    ) || xmlDoc.documentElement;

  const blocks: string[] = [];
  for (let i = 0; i < body.childNodes.length; i++) {
    const child = body.childNodes[i];
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const local = el.localName || el.nodeName.replace(/^.*:/, "");

    if (local === "p") {
      const text = extractParagraphTextFromXmlElement(el);
      blocks.push(text);
    } else if (local === "tbl") {
      const tableText = extractTableTextFromXmlElement(el);
      if (tableText.trim()) {
        blocks.push(tableText);
      }
    }
  }

  // Join paragraphs with double newline for clean academic structure while trimming excessive blank runs
  return blocks
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function importTextFromFile(
  file: File
): Promise<{ text: string; format: "txt" | "md" | "docx" }> {
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error("Файл слишком большой (максимум 20 МБ).");
  }

  const ext = getExtension(file.name);
  if (ext === "docx") {
    const buffer = await file.arrayBuffer();
    const text = await extractTextFromDocx(buffer);
    return { text, format: "docx" };
  }

  if (ext === "doc") {
    throw new Error(
      "Устаревший бинарный формат .doc не поддерживается браузером. Сохраните документ как .docx или .txt."
    );
  }

  if (ext === "pdf") {
    throw new Error(
      "Файлы .pdf пока не поддерживаются напрямую — скопируйте текст или экспортируйте его в .docx / .txt."
    );
  }

  if (ext !== "txt" && ext !== "md" && ext !== "markdown" && file.type && !file.type.startsWith("text/")) {
    throw new Error("Поддерживаются файлы .txt, .md и .docx.");
  }

  const text = await file.text();
  return {
    text,
    format: ext === "md" || ext === "markdown" ? "md" : "txt",
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

async function buildDocxBlob(text: string): Promise<Blob> {
  const zip = new JSZip();

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const paragraphsXml = lines
    .map((line) => {
      if (!line) {
        return `<w:p/>`;
      }
      if (line.includes("\t")) {
        const parts = line.split("\t");
        const runs = parts
          .map((part, idx) => {
            const tabXml = idx > 0 ? "<w:tab/>" : "";
            return `<w:r>${tabXml}<w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
          })
          .join("");
        return `<w:p>${runs}</w:p>`;
      }
      return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`;
    })
    .join("");

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("word/_rels/document.xml.rels", docRelsXml);
  zip.file("word/document.xml", documentXml);

  return zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export async function exportTextAsFile(
  text: string,
  title: string,
  format: ExportFormat
): Promise<void> {
  const baseName = sanitizeFilename(title);
  if (format === "docx") {
    const blob = await buildDocxBlob(text);
    triggerBlobDownload(blob, `${baseName}.docx`);
    return;
  }

  const mime = format === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
  const blob = new Blob([text], { type: mime });
  triggerBlobDownload(blob, `${baseName}.${format}`);
}
