/**
 * @license
 * SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Commons-Clause-1.0
 */

/*
  The Simon Systems reskin draws the first line of each panel as a window's
  title bar, going by what is in it. The stylesheet used to work that out by
  itself, with :has(). A page with those rules has to look at every element
  again whenever anything is put in or taken out anywhere below them: a pixel
  avatar changing frame in a layout's preview cost 80 ms each time, on every
  element of the dashboard.

  So it is worked out here, only when the panels' own contents change, and
  written on the element for ss-ui.css to go by:
    data-ss-bar="bar"    drawn as a title bar
             ... fold    it is itself a button: a section that folds
             ... head    a Connections card's bar: a tile, a name, a state
             ... keys    it ends in a button or a group of them
    data-ss-words        in a head, the box right around the name
    data-ss-after        in a head, whatever comes after that box
    data-ss-folded       on the panel: folded, the bar is all there is
*/

const has = (el: Element | null, tags: string) => Boolean(el && ` ${tags} `.includes(` ${el.localName} `));
const isFlexRow = (el: Element) => el.classList.contains('flex') && !el.classList.contains('flex-col');

/** An icon first and words right after it. */
const iconThen = (el: Element, tags: string) => has(el.firstElementChild, 'svg') && has(el.firstElementChild!.nextElementSibling, tags);

/** What the first thing in a panel is to the stylesheet, as the words of data-ss-bar. Nothing for most. */
export function barKind(panel: Element): string {
  const first = panel.firstElementChild;
  if (!first) return '';
  const upper = first.classList.contains('uppercase');
  const kinds: string[] = [];
  if (panel.classList.contains('glass-panel')) {
    const head = has(first, 'div') && first.classList.contains('mb-6') && Boolean(first.querySelector('h3'));
    if (!isFlexRow(panel) && !panel.parentElement?.closest('.glass-panel')) {
      if ((has(first, 'div button header') && iconThen(first, 'span h2 h3 h4 div')) || (upper && has(first, 'span div p h2 h3')) || has(first, 'h2 h3') || head) kinds.push('bar');
      if (has(first, 'button') && iconThen(first, 'span div')) kinds.push('fold');
    }
    if (head) kinds.push('head');
  }
  if (!kinds.includes('bar') && panel.matches('.ss-card[data-home]')) {
    const line = has(first, 'div') ? first.firstElementChild : first;
    if (has(line, 'p') && line!.classList.contains('uppercase')) kinds.push('bar');
  }
  if (kinds.length && first.childElementCount > 1 && has(first.lastElementChild, 'button div')) kinds.push('keys');
  return kinds.join(' ');
}

const put = (el: Element, name: string, value: string | null) => {
  if (value === null) el.removeAttribute(name);
  else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
};

/** Write it on every panel there is, and take it off whatever is no longer one. */
export function markBars(root: ParentNode = document) {
  const bars = new Set<Element>();
  const words = new Set<Element>();
  const after = new Set<Element>();
  const folded = new Set<Element>();
  for (const panel of root.querySelectorAll('.glass-panel, .ss-card[data-home]')) {
    const kind = barKind(panel);
    const first = panel.firstElementChild;
    if (first && kind) { bars.add(first); put(first, 'data-ss-bar', kind); }
    if (first && kind.includes('head')) for (const h of first.querySelectorAll('div > h3')) if (h.parentElement !== first) {
      words.add(h.parentElement!); put(h.parentElement!, 'data-ss-words', '');
      for (let next = h.parentElement!.nextElementSibling; next; next = next.nextElementSibling) { after.add(next); put(next, 'data-ss-after', ''); }
    }
    if (first && has(first, 'button') && panel.childElementCount === 1 && panel.classList.contains('glass-panel')) { folded.add(panel); put(panel, 'data-ss-folded', ''); }
  }
  for (const [name, keep] of [['data-ss-bar', bars], ['data-ss-words', words], ['data-ss-after', after], ['data-ss-folded', folded]] as const) {
    for (const el of root.querySelectorAll(`[${name}]`)) if (!keep.has(el)) put(el, name, null);
  }
}

/** Whether a change can have made or unmade a bar: not one inside a drawing, or on a layout's canvas. */
const matters = (m: MutationRecord) => {
  const el = m.target as Element;
  return !(el instanceof SVGElement) && !el.closest?.('.canvas-stage');
};

/** From now on, before each paint that follows a change. */
export function watchBars() {
  markBars();
  const watch = new MutationObserver((changes) => { if (changes.some(matters)) markBars(); });
  watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-home'] });
}
