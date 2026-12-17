import type { Note } from "@/lib/sync";

/* Highlights are stored as character offsets into the article's plain text (plus the quoted words),
   so they survive any change of font, size or layout, and sync between devices as plain numbers. */

/** Characters of text from the start of `root` to (node, offset). */
export function offsetOf(root: Node, node: Node, offset: number) {
  const r = document.createRange();
  r.setStart(root, 0);
  r.setEnd(node, offset);
  return r.toString().length;
}

/** The text node and the offset inside it at a character offset, for scrolling or paging to a spot. */
export function pointAt(root: Node, target: number): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let last: Text | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    if (pos + len > target && n.data.trim()) return { node: n, offset: Math.max(0, target - pos) };
    pos += len;
    last = n;
  }
  return last ? { node: last, offset: last.data.length } : null;
}

/** The selection as offsets inside `root`, trimmed of surrounding spaces; null when it is empty or leaves the article. */
export function selectionOffsets(root: HTMLElement): { s: number; e: number; q: string; range: Range } | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const raw = range.toString();
  const q = raw.trim();
  if (!q || q.length > 4000) return null;
  const s = offsetOf(root, range.startContainer, range.startOffset) + (raw.length - raw.trimStart().length);
  return { s, e: s + q.length, q, range };
}

/** Removes every painted mark and joins the text back together. */
export function unpaint(root: HTMLElement) {
  const marks = root.querySelectorAll("mark[data-id]");
  if (!marks.length) return;
  for (const m of marks) m.replaceWith(...m.childNodes);
  root.normalize();
}

const SKIP_PARENTS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "UL", "OL", "DL"]);

/** Paints the notes into the article as <mark> elements. Offsets that drifted are re-found by their quote. */
export function paint(root: HTMLElement, notes: [string, Note][]) {
  unpaint(root);
  if (!notes.length) return;
  const text = root.textContent ?? "";
  const sorted = notes
    .map(([id, n]) => {
      let { s, e } = n;
      if (text.slice(s, e) !== n.q) {
        // Find the quote closest to where it used to be.
        let best = -1;
        for (let i = text.indexOf(n.q); i >= 0; i = text.indexOf(n.q, i + 1)) if (best < 0 || Math.abs(i - s) < Math.abs(best - s)) best = i;
        if (best < 0) return null;
        s = best;
        e = best + n.q.length;
      }
      return { id, n, s, e };
    })
    .filter((x) => x !== null)
    .sort((a, b) => a.s - b.s);

  for (const { id, n, s, e } of sorted) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: [Text, number, number][] = [];
    let pos = 0;
    for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
      const a = pos;
      pos += t.data.length;
      if (pos <= s) continue;
      if (a >= e) break;
      if (SKIP_PARENTS.has(t.parentElement?.tagName ?? "")) continue;
      const from = Math.max(0, s - a);
      const to = Math.min(t.data.length, e - a);
      if (to > from) parts.push([t, from, to]);
    }
    parts.forEach(([t, from, to], i) => {
      let piece = t;
      if (from > 0) piece = piece.splitText(from);
      if (to - from < piece.data.length) piece.splitText(to - from);
      const m = document.createElement("mark");
      m.dataset.id = id;
      m.dataset.k = n.k;
      m.dataset.c = n.c;
      if (n.n && i === parts.length - 1) m.dataset.note = "";
      piece.replaceWith(m);
      m.append(piece);
    });
  }
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
