import { formatDepth } from '#lib/core/dive/format.js';
import type { ProfileSample } from '#lib/core/dive/types.js';

/**
 * The helpers of the dive diary: headings to write under, a line of facts and a moment of the
 * dive. The diary is the dive's own text (Markdown), so a helper only ever adds plain text.
 */

export interface DiaryPrompt {
  heading: string;
  /** What to think of; shown while the part is empty. */
  hint: string;
}

/** In the order of a dive, which is also the order the parts keep in the text. */
export const DIARY_PROMPTS: readonly DiaryPrompt[] = [
  { heading: 'Before the dive', hint: 'The plan, the trip there, how you felt' },
  { heading: 'The dive', hint: 'Going in, the way you took, where you turned' },
  { heading: 'What I saw', hint: 'Animals, rooms, wreckage, light' },
  { heading: 'Gear and gas', hint: 'What was new, what worked, what did not' },
  { heading: 'Afterwards', hint: 'Coming out, the people, the coffee' },
  { heading: 'Next time', hint: 'What to do again, what to do differently' },
];

/** A change to the text: replace `from`–`to` by `insert` and put the cursor at `cursor`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  cursor: number;
}

const HEADING = /^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;

interface Part {
  heading: string;
  start: number;
  /** Where the text under the heading ends. */
  end: number;
}

function parts(text: string): Part[] {
  const found = [...text.matchAll(HEADING)].map((match) => ({
    heading: match[1].toLowerCase(),
    start: match.index,
  }));
  return found.map((part, i) => ({ ...part, end: found[i + 1]?.start ?? text.length }));
}

/** The prompts that already have a heading in the text. */
export function usedPrompts(text: string): Set<string> {
  const headings = new Set(parts(text).map((part) => part.heading));
  return new Set(
    DIARY_PROMPTS.map((prompt) => prompt.heading).filter((h) => headings.has(h.toLowerCase())),
  );
}

/** The blank line a new block needs after `text`. */
function gapAfter(text: string): string {
  if (!text.trim()) return '';
  return text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
}

/**
 * Go to a part of the diary. One that is there gets the cursor at its end; a new one is put
 * before the first part that comes later in a dive, else at the end.
 */
export function promptEdit(text: string, heading: string): TextEdit {
  const all = parts(text);
  const existing = all.find((part) => part.heading === heading.toLowerCase());
  if (existing) {
    const written = text.slice(existing.start, existing.end).trimEnd();
    const end = existing.start + written.length;
    if (written.includes('\n')) return { from: end, to: end, insert: '', cursor: end };
    const insert = text.slice(end).startsWith('\n\n') ? '' : '\n\n';
    return { from: end, to: end, insert, cursor: end + 2 };
  }
  const order = DIARY_PROMPTS.map((prompt) => prompt.heading.toLowerCase());
  const place = order.indexOf(heading.toLowerCase());
  const next = all.find((part) => order.indexOf(part.heading) > place);
  const at = next?.start ?? text.length;
  const before = gapAfter(text.slice(0, at));
  const title = `${before}## ${heading}\n\n`;
  return {
    from: at,
    to: at,
    insert: next ? `${title}\n\n` : title,
    cursor: at + title.length,
  };
}

/** Put a line of its own at the cursor, after the line the cursor is in. */
export function lineEdit(text: string, at: number, line: string): TextEdit {
  const newline = text.indexOf('\n', at);
  const end = newline < 0 ? text.length : newline;
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const empty = !text.slice(lineStart, end).trim();
  const insert = empty ? line : `\n${line}`;
  return { from: end, to: end, insert, cursor: end + insert.length };
}

/** Bold on or off for the selection; without one, bold marks with the cursor between them. */
export function boldEdit(text: string, from: number, to: number): TextEdit {
  const marked =
    from >= 2 && text.slice(from - 2, from) === '**' && text.slice(to, to + 2) === '**';
  const chosen = text.slice(from, to);
  if (marked) return { from: from - 2, to: to + 2, insert: chosen, cursor: to - 2 };
  const insert = `**${chosen}**`;
  return { from, to, insert, cursor: chosen ? from + insert.length : from + 2 };
}

/** The depth at a minute of the dive, from its profile; null outside it. */
export function depthAt(
  samples: readonly ProfileSample[] | null | undefined,
  minute: number,
): number | null {
  if (!samples?.length || !Number.isFinite(minute) || minute < 0) return null;
  const t = minute * 60;
  if (t > samples[samples.length - 1].t) return null;
  const after = samples.findIndex((sample) => sample.t >= t);
  const b = samples[after];
  const a = samples[after - 1] ?? b;
  const depth = b.t === a.t ? b.d : a.d + ((b.d - a.d) * (t - a.t)) / (b.t - a.t);
  return Math.round(depth * 10) / 10;
}

/** "- **23 min, 16.3 m**: " */
export function momentLine(
  minute: number,
  samples: readonly ProfileSample[] | null | undefined,
): string {
  const depth = depthAt(samples, minute);
  return `- **${minute} min${depth === null ? '' : `, ${formatDepth(depth)}`}**: `;
}

export interface DiveFacts {
  site: string | null;
  buddies: string[];
  duration: number | null;
  depth: number | null;
  water: number | null;
  visibility: number | null;
}

/** How the diary, which visitors read, names a person: by the alias where set, hidden ones not at all. */
export function diaryName(person: {
  first_name: string;
  alias: string | null;
  display: string;
}): string | null {
  if (person.display === 'hidden') return null;
  return person.alias || person.first_name;
}

/** What the form already knows, as a sentence to start from; empty when it knows nothing. */
export function factsLine(facts: DiveFacts): string {
  const buddies =
    facts.buddies.length > 1
      ? `${facts.buddies.slice(0, -1).join(', ')} and ${facts.buddies.at(-1)}`
      : (facts.buddies[0] ?? '');
  const where = [facts.site, buddies && `with ${buddies}`].filter(Boolean).join(' ');
  const numbers = [
    facts.duration && `${facts.duration} min`,
    facts.depth && `to ${formatDepth(facts.depth)}`,
    facts.water !== null && `water ${facts.water} °C`,
    facts.visibility !== null && `visibility ${facts.visibility} m`,
  ].filter(Boolean);
  const sentences = [where, numbers.join(', ')].filter(Boolean);
  return sentences.map((s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`).join(' ');
}

export function wordCount(text: string): number {
  return text.replace(/[#*_>`-]+/g, ' ').match(/\S+/g)?.length ?? 0;
}
