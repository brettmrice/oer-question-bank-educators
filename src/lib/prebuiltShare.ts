import LZString from 'lz-string';
import { getGitHubConfig } from '@/config/github';
import type { QuizWorkspaceRecord } from '@/lib/db';
import {
  cloneQuizStructure,
  formatQuizQuestionCount,
  normalizeQuizStructure,
  pruneStructureIfFlat,
  type QuizStructure,
} from '@/lib/quizStructure';
import { createQuiz, listQuizzes, makeUniqueQuizName } from '@/lib/quizStore';

export type PrebuiltShareMode = 'educator' | 'practice';

export interface PrebuiltSharePayload {
  title: string;
  description: string;
  author?: string;
  institution?: string;
  tags: string[];
  questionIds: string[];
  customPoints?: Record<string, number>;
  structure?: QuizStructure;
  license: 'CC0-1.0';
}

export interface ParsedPrebuiltHash {
  kind: 'lz' | 'catalog' | 'gist';
  mode: PrebuiltShareMode;
  payload?: PrebuiltSharePayload;
  refId?: string;
  rawHash: string;
}

const MAX_LZ_HASH_CHARS = 32_768;
const MAX_LZ_DECOMPRESSED_CHARS = 262_144;
const MAX_LZ_DICT_SIZE = 65_536;
const MAX_PREBUILT_QUESTION_IDS = 1_000;
const LZ_KEY_STR_URI_SAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
const LZ_BASE_REVERSE_MAP = new Map<string, number>();
for (let i = 0; i < LZ_KEY_STR_URI_SAFE.length; i += 1) {
  LZ_BASE_REVERSE_MAP.set(LZ_KEY_STR_URI_SAFE[i], i);
}

/**
 * Bounded LZString `decompressFromEncodedURIComponent` decoder.
 * Aborts immediately inside the LZW loop once output length exceeds `maxOutputChars`
 * so crafted hash links cannot trigger memory exhaustion.
 */
export function decompressLzEncodedBounded(
  encoded: string,
  maxOutputChars: number = MAX_LZ_DECOMPRESSED_CHARS,
): string | null {
  if (!encoded || encoded.length > MAX_LZ_HASH_CHARS) return null;
  const input = encoded.replace(/ /g, '+');
  const length = input.length;
  const resetValue = 32;

  const getNextValue = (index: number): number => {
    const ch = input.charAt(index);
    return LZ_BASE_REVERSE_MAP.get(ch) ?? -1;
  };

  const firstVal = getNextValue(0);
  if (firstVal < 0) return null;

  const data = { val: firstVal, position: resetValue, index: 1 };
  const readBits = (numBits: number): number | null => {
    let bits = 0;
    const maxpower = Math.pow(2, numBits);
    let power = 1;
    while (power !== maxpower) {
      const resb = data.val & data.position;
      data.position >>= 1;
      if (data.position === 0) {
        data.position = resetValue;
        if (data.index < length) {
          const next = getNextValue(data.index++);
          if (next < 0) return null;
          data.val = next;
        } else {
          data.val = 0;
        }
      }
      bits |= (resb > 0 ? 1 : 0) * power;
      power <<= 1;
    }
    return bits;
  };

  const dictionary: string[] = ['0', '1', '2'];
  const result: string[] = [];
  let totalChars = 0;
  let enlargeIn = 4;
  let dictSize = 4;
  let numBits = 3;

  const next = readBits(2);
  if (next === null) return null;
  let c: string;
  switch (next) {
    case 0: {
      const b = readBits(8);
      if (b === null) return null;
      c = String.fromCharCode(b);
      break;
    }
    case 1: {
      const b = readBits(16);
      if (b === null) return null;
      c = String.fromCharCode(b);
      break;
    }
    case 2:
      return '';
    default:
      return null;
  }

  dictionary[3] = c;
  let w = c;
  result.push(c);
  totalChars += c.length;
  if (totalChars > maxOutputChars) return null;

  while (true) {
    if (data.index > length) return '';
    const cc = readBits(numBits);
    if (cc === null) return null;

    let code = cc;
    if (code === 0) {
      const b = readBits(8);
      if (b === null) return null;
      dictionary[dictSize++] = String.fromCharCode(b);
      code = dictSize - 1;
      enlargeIn -= 1;
    } else if (code === 1) {
      const b = readBits(16);
      if (b === null) return null;
      dictionary[dictSize++] = String.fromCharCode(b);
      code = dictSize - 1;
      enlargeIn -= 1;
    } else if (code === 2) {
      return result.join('');
    }

    if (dictSize > MAX_LZ_DICT_SIZE) return null;

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits += 1;
    }

    let entry: string;
    if (code < dictionary.length && dictionary[code] !== undefined) {
      entry = dictionary[code];
    } else if (code === dictSize) {
      entry = w + w.charAt(0);
    } else {
      return null;
    }

    totalChars += entry.length;
    if (totalChars > maxOutputChars) return null;
    result.push(entry);

    dictionary[dictSize++] = w + entry.charAt(0);
    enlargeIn -= 1;
    w = entry;

    if (enlargeIn === 0) {
      enlargeIn = Math.pow(2, numBits);
      numBits += 1;
    }
  }
}

const FORBIDDEN_RECORD_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

export function sanitizeCustomPoints(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 500) break;
    if (FORBIDDEN_RECORD_KEYS.has(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1000) {
      out[k] = v;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

export function encodePrebuiltHashUrl(
  payload: PrebuiltSharePayload,
  mode: PrebuiltShareMode = 'educator',
  baseHref?: string,
): string {
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  const hash = `#prebuilt=lz:${compressed}&mode=${mode}`;
  if (baseHref) {
    return `${baseHref.split('#')[0]}${hash}`;
  }
  if (typeof window !== 'undefined') {
    return `${window.location.href.split('#')[0]}${hash}`;
  }
  return hash;
}

export function encodeCatalogHashUrl(
  catalogId: string,
  mode: PrebuiltShareMode = 'educator',
  baseHref?: string,
): string {
  const hash = `#prebuilt=catalog:${encodeURIComponent(catalogId)}&mode=${mode}`;
  if (baseHref) {
    return `${baseHref.split('#')[0]}${hash}`;
  }
  if (typeof window !== 'undefined') {
    return `${window.location.href.split('#')[0]}${hash}`;
  }
  return hash;
}

export function parsePrebuiltLocationHash(hashInput: string): ParsedPrebuiltHash | null {
  const cleanHash = hashInput.includes('#')
    ? hashInput.slice(hashInput.indexOf('#') + 1)
    : hashInput;
  if (!cleanHash || !cleanHash.includes('prebuilt=')) return null;

  const params = new Map<string, string>();
  for (const part of cleanHash.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    const rawVal = eqIdx >= 0 ? part.slice(eqIdx + 1) : '';
    try {
      params.set(decodeURIComponent(rawKey), decodeURIComponent(rawVal));
    } catch {
      params.set(rawKey, rawVal);
    }
  }
  const prebuiltParam = params.get('prebuilt');
  if (!prebuiltParam) return null;

  const rawMode = params.get('mode');
  const mode: PrebuiltShareMode = rawMode === 'practice' ? 'practice' : 'educator';

  if (prebuiltParam.startsWith('lz:')) {
    const encoded = prebuiltParam.slice(3);
    if (!encoded || encoded.length > MAX_LZ_HASH_CHARS) return null;
    const json = decompressLzEncodedBounded(encoded, MAX_LZ_DECOMPRESSED_CHARS);
    if (!json || json.length > MAX_LZ_DECOMPRESSED_CHARS) return null;
    try {
      const parsed = JSON.parse(json) as Partial<PrebuiltSharePayload>;
      if (
        typeof parsed.title !== 'string' ||
        !parsed.title.trim() ||
        !Array.isArray(parsed.questionIds) ||
        parsed.questionIds.length > MAX_PREBUILT_QUESTION_IDS
      ) {
        return null;
      }
      const cleanCustomPoints = sanitizeCustomPoints(parsed.customPoints);
      const cleanQuestionIds = parsed.questionIds.filter(
        (id): id is string => typeof id === 'string',
      );
      const cleanStructure =
        parsed.structure && typeof parsed.structure === 'object' && Array.isArray(parsed.structure.items)
          ? pruneStructureIfFlat(normalizeQuizStructure(cleanQuestionIds, parsed.structure))
          : undefined;
      return {
        kind: 'lz',
        mode,
        rawHash: `#${cleanHash}`,
        payload: {
          title: parsed.title.trim().slice(0, 200),
          description: typeof parsed.description === 'string' ? parsed.description.slice(0, 2000) : '',
          author: typeof parsed.author === 'string' ? parsed.author.slice(0, 120) : undefined,
          institution: typeof parsed.institution === 'string' ? parsed.institution.slice(0, 120) : undefined,
          tags: Array.isArray(parsed.tags)
            ? parsed.tags.filter((t): t is string => typeof t === 'string').slice(0, 50)
            : [],
          questionIds: cleanQuestionIds,
          ...(cleanCustomPoints ? { customPoints: cleanCustomPoints } : {}),
          ...(cleanStructure ? { structure: cleanStructure } : {}),
          license: 'CC0-1.0',
        },
      };
    } catch {
      return null;
    }
  }

  if (prebuiltParam.startsWith('catalog:')) {
    return {
      kind: 'catalog',
      mode,
      refId: prebuiltParam.slice('catalog:'.length),
      rawHash: `#${cleanHash}`,
    };
  }

  if (prebuiltParam.startsWith('gist:')) {
    return {
      kind: 'gist',
      mode,
      refId: prebuiltParam.slice('gist:'.length),
      rawHash: `#${cleanHash}`,
    };
  }

  return null;
}

export async function clonePrebuiltToWorkspace(
  payload: PrebuiltSharePayload,
  sourcePrebuiltId?: string,
  shareUrl?: string,
): Promise<QuizWorkspaceRecord> {
  const existingQuizzes = await listQuizzes();
  const uniqueName = makeUniqueQuizName(
    payload.title,
    existingQuizzes.map((q) => q.name),
    { suffixLabel: 'Remix' },
  );
  return createQuiz(uniqueName, payload.description, {
    questionIds: payload.questionIds,
    customPoints: payload.customPoints,
    structure: cloneQuizStructure(payload.structure),
    tags: payload.tags,
    sourcePrebuiltId,
    remixedFrom: {
      title: payload.title,
      author: payload.author,
      shareUrl,
      remixedAt: new Date().toISOString(),
    },
    activate: true,
  });
}

export function buildPrebuiltCatalogIssueUrl(
  payload: PrebuiltSharePayload,
  repoSlug: string = getGitHubConfig().repo,
): string {
  const issueTitle = encodeURIComponent(`[Pre-Built Quiz] ${payload.title}`);
  const countLabel = formatQuizQuestionCount({
    questionIds: payload.questionIds,
    structure: payload.structure,
  });
  const bodyContent = [
    '### Community Pre-Built Quiz Submission (CC0 1.0)',
    '',
    `- **Title:** ${payload.title}`,
    `- **Author / Institution:** ${payload.author || 'Anonymous'}${payload.institution ? ` (${payload.institution})` : ''}`,
    `- **Question Count:** ${countLabel}`,
    '',
    '```json',
    JSON.stringify(payload, null, 2),
    '```',
  ].join('\n');
  const maxBodyChars = 5500;
  const safeBody =
    bodyContent.length > maxBodyChars
      ? `${bodyContent.slice(0, maxBodyChars)}\n...\n(Truncated to fit URL limit — please paste the exported JSON payload here.)`
      : bodyContent;
  const body = encodeURIComponent(safeBody);
  return `https://github.com/${repoSlug}/issues/new?labels=prebuilt-quiz&title=${issueTitle}&body=${body}`;
}
