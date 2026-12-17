/* Page turns, after the React Bits Pro PageFlip: a leaf hinged at the spine turns through 180 degrees,
   a front and a back face with hidden backfaces, the same easeInOut curve. Here each face is a clipped copy
   of the article's own columns, so the page you turn is the page you were reading. */

export type Geometry = { pageW: number; pageH: number; gap: number; spread: boolean };

const CURVE = "cubic-bezier(0.65, 0, 0.35, 1)";

/** A copy of the text column `index`, clipped to one page; `inset` leaves room for half the spine. */
function face(flow: HTMLElement, index: number, g: Geometry, inset = 0, width = g.pageW + inset) {
  const wrap = document.createElement("div");
  wrap.className = "leaf-face";
  wrap.style.width = `${width}px`;
  wrap.style.height = `${g.pageH}px`;
  const copy = flow.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
  copy.style.transform = `translateX(${inset - index * (g.pageW + g.gap)}px)`;
  wrap.append(copy);
  const shade = document.createElement("div");
  shade.className = "leaf-shade";
  wrap.append(shade);
  return wrap;
}

function place(el: HTMLElement, left: number, width: number, h: number) {
  el.style.left = `${left}px`;
  el.style.width = `${width}px`;
  el.style.height = `${h}px`;
  return el;
}

export type Turn = { finish: () => void };

/**
 * Turns from page `from` to page `to` (both the first visible column). `show(page)` moves the real text,
 * at the moment the leaf hides the change; `done` runs once the copies are gone.
 */
export function turnPage(layer: HTMLElement, flow: HTMLElement, g: Geometry, from: number, to: number, show: (p: number) => void, done: () => void): Turn {
  const forward = to > from;
  const nodes: HTMLElement[] = [];
  const anims: Animation[] = [];
  const add = (el: HTMLElement) => (layer.append(el), nodes.push(el), el);
  const leaf = document.createElement("div");
  leaf.className = "leaf";

  if (g.spread) {
    const hinge = g.pageW + g.gap / 2;
    const half = g.pageW + g.gap / 2;
    // What lies under the leaf until it lands: the page it is about to cover.
    const cover = face(flow, forward ? from : from + 1, g);
    cover.classList.add("leaf-cover");
    add(place(cover, forward ? 0 : g.pageW + g.gap, g.pageW, g.pageH));
    const front = face(flow, forward ? from + 1 : to + 1, g, g.gap / 2, half);
    const back = face(flow, forward ? to : from, g, 0, half);
    back.classList.add("back");
    leaf.append(front, back);
    add(place(leaf, hinge, half, g.pageH));
    show(to);
    const a = forward ? 0 : -180;
    const b = forward ? -180 : 0;
    const opts = { duration: 760, easing: CURVE, fill: "both" as const };
    anims.push(leaf.animate([{ transform: `rotateY(${a}deg)` }, { transform: `rotateY(${b}deg)` }], opts));
    // Light falls off as the leaf stands up, and returns as it lies down on the other side.
    const shade = (el: HTMLElement, frames: number[]) => anims.push(el.querySelector<HTMLElement>(".leaf-shade")!.animate(frames.map((o) => ({ opacity: o })), opts));
    shade(front, forward ? [0, 0.32, 0.32] : [0.32, 0.32, 0]);
    shade(back, forward ? [0.32, 0.32, 0] : [0, 0.32, 0.32]);
    anims.push(leaf.animate([{ boxShadow: "0 0 0 rgb(0 0 0 / 0)" }, { boxShadow: "0 10px 40px rgb(0 0 0 / 0.22)" }, { boxShadow: "0 0 0 rgb(0 0 0 / 0)" }], opts));
  } else {
    // One page: the page lifts away from its left edge (forward), or swings back in (backward).
    const front = face(flow, forward ? from : to, g);
    leaf.append(front);
    add(place(leaf, 0, g.pageW, g.pageH));
    if (forward) show(to);
    // The leaf stays solid while it swings, so it uncovers the next page instead of ghosting over it,
    // and only fades in the last few degrees, where it is almost edge-on.
    const opts = { duration: 560, easing: CURVE, fill: "both" as const };
    const flat = { transform: "rotateY(0deg)", opacity: 1 };
    const up = { transform: "rotateY(-80deg)", opacity: 1 };
    const gone = { transform: "rotateY(-90deg)", opacity: 0 };
    const frames = forward
      ? [{ ...flat, offset: 0 }, { ...up, offset: 0.88 }, { ...gone, offset: 1 }]
      : [{ ...gone, offset: 0 }, { ...up, offset: 0.12 }, { ...flat, offset: 1 }];
    anims.push(leaf.animate(frames, opts));
    anims.push(front.querySelector<HTMLElement>(".leaf-shade")!.animate(forward ? [{ opacity: 0 }, { opacity: 0.5 }] : [{ opacity: 0.5 }, { opacity: 0 }], opts));
    anims.push(leaf.animate([{ boxShadow: "0 0 0 rgb(0 0 0 / 0)" }, { boxShadow: "12px 0 30px rgb(0 0 0 / 0.18)" }, { boxShadow: "0 0 0 rgb(0 0 0 / 0)" }], opts));
  }

  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    if (!g.spread && !forward) show(to);
    for (const n of nodes) n.remove();
    done();
  };
  anims[0].finished.then(end, end);
  return {
    finish: () => {
      for (const a of anims) a.finish();
      end();
    },
  };
}
