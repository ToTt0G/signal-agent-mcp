export type SignalTextStyleType =
  | "BOLD"
  | "ITALIC"
  | "STRIKETHROUGH"
  | "MONOSPACE"
  | "SPOILER";

export interface ParsedMention {
  start: number;
  length: number;
  author: string;
}

export interface MarkdownSignalResult {
  message: string;
  textStyles: string[];
  mentions: string[];
}

export function parseMentionString(raw: string): ParsedMention | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d+):(\d+):(.+)$/);
  if (!match) return null;
  const start = Number(match[1]);
  const length = Number(match[2]);
  const author = match[3].trim();
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0 || !author) {
    return null;
  }
  return { start, length, author };
}

interface DelimiterSpec {
  marker: string;
  style: SignalTextStyleType;
  recurse: boolean;
  singleChar?: boolean;
}

const DELIMITERS: DelimiterSpec[] = [
  { marker: "**", style: "BOLD", recurse: true },
  { marker: "~~", style: "STRIKETHROUGH", recurse: true },
  { marker: "||", style: "SPOILER", recurse: true },
  { marker: "`", style: "MONOSPACE", recurse: false },
  { marker: "*", style: "ITALIC", recurse: true, singleChar: true },
];

function findClosingDelimiter(
  src: string,
  from: number,
  end: number,
  spec: DelimiterSpec
): number {
  const m = spec.marker;
  const mLen = m.length;

  if (spec.singleChar) {
    // Reject opening * if immediately followed by whitespace or another *
    if (from >= end || /\s/.test(src[from]) || src[from] === "*") {
      return -1;
    }
    let idx = from;
    while (idx < end) {
      if (src[idx] === "*" && src[idx + 1] !== "*" && src[idx - 1] !== "*") {
        if (idx > from && !/\s/.test(src[idx - 1])) {
          return idx;
        }
      }
      idx++;
    }
    return -1;
  }

  let idx = from;
  while (idx <= end - mLen) {
    if (src.startsWith(m, idx)) {
      if (idx > from) {
        return idx;
      }
      return -1;
    }
    idx++;
  }
  return -1;
}

/**
 * Parses inline Markdown (**bold**, *italic*, ~~strike~~, `mono`, ||spoiler||) into
 * plain text + Signal UTF-16 code-unit textStyles ("start:length:STYLE"), and
 * accurately remaps any explicit @mentions ("start:length:author") computed against
 * the pre-stripped Markdown string into exact UTF-16 code-unit offsets on the output.
 */
export function parseMarkdownToSignalStyles(
  input: string,
  explicitMentions?: Array<string | ParsedMention>
): MarkdownSignalResult {
  const origToOut = new Array<number>(input.length + 1).fill(0);
  const styles: Array<{ start: number; length: number; style: SignalTextStyleType }> = [];
  let out = "";

  const walk = (start: number, end: number): void => {
    let i = start;
    while (i < end) {
      let matchedSpec: DelimiterSpec | null = null;
      let closeIdx = -1;

      for (const spec of DELIMITERS) {
        const mLen = spec.marker.length;
        if (i + mLen <= end && input.startsWith(spec.marker, i)) {
          // For single *, avoid matching ** as two single *
          if (spec.singleChar && input.startsWith("**", i)) {
            continue;
          }
          const candidateClose = findClosingDelimiter(input, i + mLen, end, spec);
          if (candidateClose !== -1) {
            matchedSpec = spec;
            closeIdx = candidateClose;
            break;
          }
        }
      }

      if (matchedSpec && closeIdx !== -1) {
        const mLen = matchedSpec.marker.length;
        const styleStart = out.length;
        for (let k = i; k < i + mLen; k++) {
          origToOut[k] = styleStart;
        }

        if (matchedSpec.recurse) {
          walk(i + mLen, closeIdx);
        } else {
          for (let k = i + mLen; k < closeIdx; k++) {
            origToOut[k] = out.length;
            out += input[k];
          }
        }

        const styleEnd = out.length;
        for (let k = closeIdx; k < closeIdx + mLen; k++) {
          origToOut[k] = styleEnd;
        }

        if (styleEnd > styleStart) {
          styles.push({
            start: styleStart,
            length: styleEnd - styleStart,
            style: matchedSpec.style,
          });
        }
        i = closeIdx + mLen;
      } else {
        origToOut[i] = out.length;
        out += input[i];
        i++;
      }
    }
  };

  walk(0, input.length);
  origToOut[input.length] = out.length;

  styles.sort((a, b) => a.start - b.start || a.length - b.length);
  const textStyles = styles.map((s) => `${s.start}:${s.length}:${s.style}`);

  const mentions: string[] = [];
  if (explicitMentions && explicitMentions.length > 0) {
    for (const raw of explicitMentions) {
      const parsed = typeof raw === "string" ? parseMentionString(raw) : raw;
      if (!parsed) {
        if (typeof raw === "string" && raw.trim()) {
          mentions.push(raw.trim());
        }
        continue;
      }
      const origStart = Math.min(Math.max(parsed.start, 0), input.length);
      const origEnd = Math.min(Math.max(parsed.start + parsed.length, origStart), input.length);
      const mappedStart = origToOut[origStart];
      const mappedEnd = origToOut[origEnd];
      const mappedLen = mappedEnd - mappedStart;
      if (mappedLen > 0) {
        mentions.push(`${mappedStart}:${mappedLen}:${parsed.author}`);
      } else if (parsed.length > 0) {
        mentions.push(`${mappedStart}:${parsed.length}:${parsed.author}`);
      }
    }
  }

  return {
    message: out,
    textStyles,
    mentions,
  };
}

/**
 * Normalizes a phone number string for matching by stripping formatting characters
 * and ensuring a leading "+". Returns null when the input is not a valid 7-15 digit number.
 */
export function normalizePhoneForMatch(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const digitsAndPlus = trimmed.replace(/[\s().-]/g, "");
  if (/^\+?[0-9]{7,15}$/.test(digitsAndPlus)) {
    return digitsAndPlus.startsWith("+") ? digitsAndPlus : `+${digitsAndPlus}`;
  }
  return null;
}

/**
 * Recursively omits null, undefined, empty string, empty array, and empty object fields
 * while preserving false, 0, and any keys listed in preserveKeys.
 */
export function slimPayload<T>(value: T, preserveKeys?: ReadonlySet<string>): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => slimPayload(item, preserveKeys)) as unknown as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, rawVal] of Object.entries(value as Record<string, unknown>)) {
      if (rawVal === undefined) continue;
      const keep = preserveKeys?.has(key) ?? false;
      if (!keep) {
        if (rawVal === null || rawVal === "") continue;
        if (Array.isArray(rawVal) && rawVal.length === 0) continue;
      }
      const slimmed = slimPayload(rawVal, preserveKeys);
      if (!keep && slimmed !== null && typeof slimmed === "object" && !Array.isArray(slimmed)) {
        if (Object.keys(slimmed as Record<string, unknown>).length === 0) continue;
      }
      out[key] = slimmed;
    }
    return out as T;
  }
  return value;
}
