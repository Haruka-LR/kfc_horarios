import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizeScheduleCode } from "./schedule-labels";

// Vercel/serverless: avoid fake-worker module resolution failures by pinning the bundled worker path.
if (typeof window === "undefined") {
  try {
    const { pathToFileURL } = await import("node:url");
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    GlobalWorkerOptions.workerSrc = pathToFileURL(
      require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
    ).toString();
  } catch {
    // Fall back to pdfjs-dist defaults (e.g. if resolution is unavailable in this runtime).
  }
}

export type ParsedShift = {
  workDate: string;
  startTime: string | null;
  endTime: string | null;
  isDayOff: boolean;
  dayLabel: string | null;
};

export type ParsedEmployee = {
  fullName: string;
  shifts: ParsedShift[];
};

export type ParsedSchedule = {
  branchName: string;
  weekStartDate: string;
  weekEndDate: string;
  dates: string[];
  employees: ParsedEmployee[];
};

type PdfTextItem = {
  str: string;
  x: number;
  y: number;
  width: number;
  cx: number;
};

type DateColumn = {
  isoDate: string;
  cx: number;
  x: number;
};

const datePattern = /\b\d{1,2}\/\d{1,2}\/\d{4}\b/g;
const exactDatePattern = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
const timeRangeGlobalPattern = /\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}(?:\s*\([^)]+\))?/g;
const timeRangePattern = /^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})(?:\s*\(([^)]+)\))?$/;
const workerRoleSuffixPattern = /\s*\(\s*[A-Za-z0-9ÁÉÍÓÚÑáéíóúñ._-]{1,16}\s*\)\s*$/;
const codeTokenPattern = /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9][A-Za-zÁÉÍÓÚÑáéíóúñ0-9._/-]{0,23}/g;

function toIsoDate(value: string) {
  const [day, month, year] = value.split("/").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error("El PDF contiene una fecha inválida.");
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function toPdfTextItems(rawItems: unknown[]): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  for (const item of rawItems) {
    if (typeof item !== "object" || item === null || !("str" in item) || typeof item.str !== "string") continue;
    const str = item.str.trim();
    if (!str) continue;
    const transform =
      "transform" in item && Array.isArray(item.transform) && item.transform.length >= 6
        ? (item.transform as number[])
        : [1, 0, 0, 1, 0, 0];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const width = "width" in item && typeof item.width === "number" ? item.width : 0;
    items.push({ str, x, y, width, cx: x + width / 2 });
  }
  return items;
}

function groupVisualLines(items: PdfTextItem[], yTolerance = 3.5): PdfTextItem[][] {
  const sorted = [...items].sort((a, b) => (Math.abs(b.y - a.y) > yTolerance ? b.y - a.y : a.x - b.x));
  const lines: PdfTextItem[][] = [];

  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine[0].y - item.y) <= yTolerance) {
      lastLine.push(item);
    } else {
      lines.push([item]);
    }
  }

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
  }
  return lines;
}

function parseTimeRange(token: string) {
  const match = timeRangePattern.exec(token.trim());
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMinute = Number(match[2]);
  const endHour = Number(match[3]);
  const endMinute = Number(match[4]);
  if (startHour > 23 || endHour > 24 || startMinute > 59 || endMinute > 59 || (endHour === 24 && endMinute !== 0)) {
    throw new Error("El PDF contiene una hora inválida.");
  }

  return {
    startTime: `${String(startHour).padStart(2, "0")}:${String(startMinute).padStart(2, "0")}`,
    endTime: `${String(endHour).padStart(2, "0")}:${String(endMinute).padStart(2, "0")}`,
    tag: match[5]?.trim() || null,
  };
}

function parseCellItems(cellItems: PdfTextItem[], workDate: string): ParsedShift {
  if (cellItems.length === 0) {
    return {
      workDate,
      startTime: null,
      endTime: null,
      isDayOff: true,
      dayLabel: "Sin asignar",
    };
  }

  const ordered = [...cellItems].sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
  const combinedText = ordered.map((item) => item.str).join(" ").replace(/\s+/g, " ").trim();

  const timeRanges: { startTime: string; endTime: string; tag: string | null }[] = [];
  const remainder = combinedText
    .replace(timeRangeGlobalPattern, (matched) => {
      const parsed = parseTimeRange(matched);
      if (parsed) timeRanges.push(parsed);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  const extraCodes = (remainder.match(codeTokenPattern) ?? []).map((code) => code.trim()).filter(Boolean);

  if (timeRanges.length > 0) {
    const first = timeRanges[0];
    const last = timeRanges[timeRanges.length - 1];
    const notes: string[] = [];

    if (timeRanges.length === 1) {
      if (first.tag) {
        notes.push(normalizeScheduleCode(first.tag));
      }
    } else {
      notes.push(
        timeRanges
          .map((range) => {
            const base = `${range.startTime}–${range.endTime}`;
            return range.tag ? `${base} (${normalizeScheduleCode(range.tag)})` : base;
          })
          .join(" / "),
      );
    }

    if (extraCodes.length > 0) {
      notes.push(extraCodes.map(normalizeScheduleCode).join(" · "));
    }

    return {
      workDate,
      startTime: first.startTime,
      endTime: last.endTime,
      isDayOff: false,
      dayLabel: notes.length > 0 ? notes.join(" · ").slice(0, 120) : null,
    };
  }

  if (extraCodes.length > 0) {
    const normalizedCodes = extraCodes.map(normalizeScheduleCode).join(" · ");
    return {
      workDate,
      startTime: null,
      endTime: null,
      isDayOff: true,
      dayLabel: normalizedCodes.slice(0, 120),
    };
  }

  return {
    workDate,
    startTime: null,
    endTime: null,
    isDayOff: true,
    dayLabel: combinedText.slice(0, 120) || "Sin asignar",
  };
}

function isFooterOrNonWorkerText(text: string): boolean {
  return /^(?:©|\*|p[áa]gina\s+\d+|periodo\s*:|centro\s*:|horario\s+por\s+trabajador)/i.test(text);
}

function findHeaderColumns(lines: PdfTextItem[][]): { headerY: number; columns: DateColumn[] } | null {
  for (const line of lines) {
    const lineText = line.map((item) => item.str).join(" ");
    if (!/\bTRABAJADOR\b/i.test(lineText)) continue;

    const columns: DateColumn[] = [];
    for (const item of line) {
      if (exactDatePattern.test(item.str)) {
        columns.push({ isoDate: toIsoDate(item.str), cx: item.cx, x: item.x });
      } else {
        const matches = item.str.match(datePattern);
        if (matches && matches.length > 0) {
          const step = matches.length > 1 && item.width > 0 ? item.width / matches.length : 68;
          matches.forEach((dateStr, idx) => {
            const x = item.x + idx * step;
            columns.push({ isoDate: toIsoDate(dateStr), cx: x + step / 2, x });
          });
        }
      }
    }

    if (columns.length > 0) {
      return { headerY: line[0].y, columns };
    }
  }
  return null;
}

export async function parseSchedulePdf(bytes: Uint8Array): Promise<ParsedSchedule> {
  const loadingTask = getDocument({
    data: bytes,
    useSystemFonts: true,
  });

  try {
    const document = await loadingTask.promise;
    if (document.numPages > 30) {
      throw new Error("El PDF tiene demasiadas páginas para procesarlo como horario semanal.");
    }

    const pagesItems: PdfTextItem[][] = [];
    let totalChars = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = toPdfTextItems(content.items);
      for (const item of items) totalChars += item.str.length + 1;
      if (totalChars > 500_000) {
        throw new Error("El texto del PDF supera el límite permitido.");
      }
      pagesItems.push(items);
    }

    const totalItems = pagesItems.reduce((sum, list) => sum + list.length, 0);
    if (totalItems === 0) {
      throw new Error("Este PDF no contiene texto seleccionable. Los horarios escaneados requieren OCR y no se publicaron.");
    }

    const firstPageLines = groupVisualLines(pagesItems[0]);
    const firstPageTextLines = firstPageLines.map((line) => line.map((item) => item.str).join(" "));

    const periodLine = firstPageTextLines.find((line) => /^Periodo\s*:/i.test(line));
    const periodDates = periodLine?.match(datePattern) ?? [];
    if (periodDates.length !== 2) {
      throw new Error("No encontré el rango de fechas del horario. Verifica que sea un PDF de texto con el formato de horario por trabajador.");
    }

    const firstHeader = findHeaderColumns(firstPageLines);
    if (!firstHeader) {
      throw new Error("No reconocí la tabla de trabajadores y fechas de este PDF.");
    }

    const dates = firstHeader.columns.map((col) => col.isoDate);
    const weekStartDate = toIsoDate(periodDates[0]);
    const weekEndDate = toIsoDate(periodDates[1]);
    const startTimestamp = Date.parse(`${weekStartDate}T00:00:00Z`);
    const endTimestamp = Date.parse(`${weekEndDate}T00:00:00Z`);
    const expectedDays = Math.floor((endTimestamp - startTimestamp) / 86_400_000) + 1;

    if (
      dates.length < 1 ||
      dates.length > 14 ||
      dates.length !== expectedDays ||
      dates[0] !== weekStartDate ||
      dates[dates.length - 1] !== weekEndDate
    ) {
      throw new Error("Las fechas de la tabla no coinciden con el periodo indicado en el PDF.");
    }

    for (let index = 0; index < dates.length; index++) {
      const expectedDate = new Date(startTimestamp + index * 86_400_000).toISOString().slice(0, 10);
      if (dates[index] !== expectedDate) {
        throw new Error("Las fechas de la tabla no están en orden consecutivo.");
      }
    }

    const centerLine = firstPageTextLines.find((line) => /^Centro\s*:/i.test(line));
    const branchName = centerLine?.replace(/^Centro\s*:/i, "").trim() || "Tizayuca";

    const employees: ParsedEmployee[] = [];
    let activeColumns = firstHeader.columns;

    for (let pageIndex = 0; pageIndex < pagesItems.length; pageIndex++) {
      const items = pagesItems[pageIndex];
      const pageLines = pageIndex === 0 ? firstPageLines : groupVisualLines(items);
      const pageHeader = pageIndex === 0 ? firstHeader : findHeaderColumns(pageLines);

      if (pageHeader && pageHeader.columns.length === dates.length) {
        activeColumns = pageHeader.columns;
      }

      const colSpacing =
        activeColumns.length > 1
          ? activeColumns[1].cx - activeColumns[0].cx
          : 68;
      const workerBoundaryX = activeColumns[0].cx - colSpacing * 0.55;
      const minYLimit = pageHeader ? pageHeader.headerY - 8 : Number.POSITIVE_INFINITY;

      const rawWorkerItems = items
        .filter((item) => item.y < minYLimit && item.x < workerBoundaryX && !isFooterOrNonWorkerText(item.str))
        .sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));

      // Agrupar fragmentos si algún nombre largo se partió en dos líneas consecutivas muy cercanas
      const workers: { y: number; rawName: string }[] = [];
      for (const item of rawWorkerItems) {
        const previous = workers[workers.length - 1];
        if (
          previous &&
          Math.abs(previous.y - item.y) <= 8 &&
          !workerRoleSuffixPattern.test(previous.rawName)
        ) {
          previous.rawName = `${previous.rawName} ${item.str}`.trim();
          previous.y = (previous.y + item.y) / 2;
        } else {
          workers.push({ y: item.y, rawName: item.str });
        }
      }

      if (workers.length === 0) continue;

      const rowGaps: number[] = [];
      for (let i = 1; i < workers.length; i++) {
        rowGaps.push(Math.abs(workers[i - 1].y - workers[i].y));
      }
      const medianGap = rowGaps.length > 0 ? [...rowGaps].sort((a, b) => a - b)[Math.floor(rowGaps.length / 2)] : 17;
      const maxRowDistance = Math.max(11, Math.min(20, medianGap * 0.75));

      const cellsByWorker: PdfTextItem[][][] = workers.map(() =>
        Array.from({ length: activeColumns.length }, () => []),
      );

      const shiftItems = items.filter(
        (item) => item.y < minYLimit && item.x >= workerBoundaryX && !isFooterOrNonWorkerText(item.str),
      );

      for (const shiftItem of shiftItems) {
        let bestWorkerIndex = -1;
        let bestWorkerDist = Infinity;
        for (let wIdx = 0; wIdx < workers.length; wIdx++) {
          const dist = Math.abs(shiftItem.y - workers[wIdx].y);
          if (dist < bestWorkerDist) {
            bestWorkerDist = dist;
            bestWorkerIndex = wIdx;
          }
        }

        if (bestWorkerIndex < 0 || bestWorkerDist > maxRowDistance) continue;

        let bestColIndex = 0;
        let bestColDist = Infinity;
        for (let cIdx = 0; cIdx < activeColumns.length; cIdx++) {
          const dist = Math.abs(shiftItem.cx - activeColumns[cIdx].cx);
          if (dist < bestColDist) {
            bestColDist = dist;
            bestColIndex = cIdx;
          }
        }

        cellsByWorker[bestWorkerIndex][bestColIndex].push(shiftItem);
      }

      for (let wIdx = 0; wIdx < workers.length; wIdx++) {
        const cleanName = workers[wIdx].rawName
          .replace(workerRoleSuffixPattern, "")
          .trim()
          .replace(/\s+/g, " ");
        if (!cleanName || cleanName.length > 120) {
          throw new Error("Encontré una fila de trabajador con nombre inválido. No se guardó ningún dato.");
        }

        const workerCells = cellsByWorker[wIdx];
        const hasAnyData = workerCells.some((cell) => cell.length > 0);
        if (!hasAnyData) continue;

        employees.push({
          fullName: cleanName,
          shifts: workerCells.map((cell, dayIndex) => parseCellItems(cell, dates[dayIndex])),
        });

        if (employees.length > 300) {
          throw new Error("El PDF contiene demasiados trabajadores para una sola semana.");
        }
      }
    }

    if (employees.length === 0) {
      throw new Error("No encontré trabajadores en el PDF. Verifica el archivo antes de volver a intentarlo.");
    }

    const seenNames = new Set<string>();
    for (const employee of employees) {
      const normalizedName = employee.fullName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("es-MX");
      if (seenNames.has(normalizedName)) {
        throw new Error("El PDF tiene trabajadores repetidos. No se guardó ningún dato.");
      }
      seenNames.add(normalizedName);
    }

    return {
      branchName,
      weekStartDate,
      weekEndDate,
      dates,
      employees,
    };
  } finally {
    await loadingTask.destroy();
  }
}
