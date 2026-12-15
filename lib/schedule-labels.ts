export type ScheduleCodeCategory = "station" | "event";

export type ScheduleCodeDefinition = {
  code: string;
  label: string;
  category: ScheduleCodeCategory;
};

export type FormattedLabelPart = {
  label: string;
  rawCode: string | null;
  category: ScheduleCodeCategory;
  isKnown: boolean;
};

export const SCHEDULE_CODE_DICTIONARY: Record<string, ScheduleCodeDefinition> = {
  // Estaciones / áreas operativas
  COC: { code: "COC", label: "Cocina", category: "station" },
  DELIV: { code: "DELIV", label: "Delivery", category: "station" },
  PROD: { code: "PROD", label: "Producción", category: "station" },
  MOST: { code: "MOST", label: "Mostrador", category: "station" },
  TRAIN: { code: "TRAIN", label: "Entrenadora", category: "station" },
  COM: { code: "COM", label: "Comedor", category: "station" },
  GER: { code: "GER", label: "Gerencia", category: "station" },
  EMP: { code: "EMP", label: "Empaque", category: "station" },
  REPAR: { code: "REPAR", label: "Reparto", category: "station" },

  // Eventos / ausencias / descansos
  LIB: { code: "LIB", label: "Descanso", category: "event" },
  VAC: { code: "VAC", label: "Vacaciones", category: "event" },
  DBAL: { code: "DBAL", label: "Día libre", category: "event" },
  BDAYOFFPAID: { code: "BDAYOFFPAID", label: "Cumpleaños pagado", category: "event" },
};

const LEGACY_TEXT_ALIASES: Record<string, ScheduleCodeDefinition> = {
  DESCANSO: SCHEDULE_CODE_DICTIONARY.LIB,
  VACACIONES: SCHEDULE_CODE_DICTIONARY.VAC,
  "CUMPLEAÑOS PAGADO": SCHEDULE_CODE_DICTIONARY.BDAYOFFPAID,
  "DIA LIBRE": SCHEDULE_CODE_DICTIONARY.DBAL,
  "DÍA LIBRE": SCHEDULE_CODE_DICTIONARY.DBAL,
};

const SHORT_CODE_PATTERN = /^[A-Za-zÁÉÍÓÚÑáéíóúñ0-9._-]{1,24}$/;
const SPLIT_SHIFT_SEGMENT_PATTERN = /^(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2})(?:\s*\(([^)]+)\))?$/;

export function normalizeScheduleCode(rawCode: string): string {
  return rawCode.trim().replace(/\s+/g, " ").toLocaleUpperCase("es-MX");
}

export function resolveScheduleCode(rawToken: string): FormattedLabelPart {
  const trimmed = rawToken.trim().replace(/\s+/g, " ");
  const normalized = normalizeScheduleCode(trimmed);

  if (!normalized) {
    return { label: "Sin asignar", rawCode: null, category: "event", isKnown: true };
  }

  if (normalized === "SIN ASIGNAR" || normalized === "SIN TURNO") {
    return { label: trimmed, rawCode: null, category: "event", isKnown: true };
  }

  const known = SCHEDULE_CODE_DICTIONARY[normalized] ?? LEGACY_TEXT_ALIASES[normalized];
  if (known) {
    return {
      label: known.label,
      rawCode: known.code,
      category: known.category,
      isKnown: true,
    };
  }

  if (SHORT_CODE_PATTERN.test(trimmed)) {
    return {
      label: "Otro",
      rawCode: normalized,
      category: "event",
      isKnown: false,
    };
  }

  return {
    label: trimmed,
    rawCode: null,
    category: "event",
    isKnown: false,
  };
}

export function formatDayLabelParts(dayLabel: string | null | undefined): FormattedLabelPart[] {
  if (!dayLabel) return [];
  const segments = dayLabel
    .split("·")
    .map((segment) => segment.trim())
    .filter(Boolean);

  const parts: FormattedLabelPart[] = [];

  for (const segment of segments) {
    if (segment.includes("/") && /\d{1,2}:\d{2}/.test(segment)) {
      const subSegments = segment.split("/").map((item) => item.trim()).filter(Boolean);
      const formattedRanges: string[] = [];
      const collectedCodes: string[] = [];

      for (const sub of subSegments) {
        const match = SPLIT_SHIFT_SEGMENT_PATTERN.exec(sub);
        if (match) {
          const rangeText = match[1].replace(/\s*[-–]\s*/, "–");
          const rawTag = match[2]?.trim();
          if (rawTag) {
            const resolved = resolveScheduleCode(rawTag);
            const tagLabel = resolved.isKnown ? resolved.label : resolved.rawCode ?? resolved.label;
            formattedRanges.push(`${rangeText} (${tagLabel})`);
            if (resolved.rawCode) collectedCodes.push(resolved.rawCode);
          } else {
            formattedRanges.push(rangeText);
          }
        } else {
          formattedRanges.push(sub);
        }
      }

      parts.push({
        label: formattedRanges.join(" / "),
        rawCode: collectedCodes.length > 0 ? collectedCodes.join(", ") : null,
        category: "station",
        isKnown: true,
      });
      continue;
    }

    parts.push(resolveScheduleCode(segment));
  }

  return parts;
}

export function formatDayLabelSummary(dayLabel: string | null | undefined): string {
  const parts = formatDayLabelParts(dayLabel);
  if (parts.length === 0) return "";
  return parts
    .map((part) => (!part.isKnown && part.rawCode ? `${part.label} (${part.rawCode})` : part.label))
    .join(" · ");
}

export function getDayLabelRawCodes(dayLabel: string | null | undefined): string[] {
  return formatDayLabelParts(dayLabel)
    .map((part) => part.rawCode)
    .filter((code): code is string => Boolean(code));
}

export function getDayLabelTooltip(dayLabel: string | null | undefined): string | undefined {
  const parts = formatDayLabelParts(dayLabel);
  if (parts.length === 0) return undefined;
  const codes = getDayLabelRawCodes(dayLabel);
  if (codes.length === 0) return undefined;
  const summary = formatDayLabelSummary(dayLabel);
  return `${summary} · Código original: ${codes.join(", ")}`;
}
