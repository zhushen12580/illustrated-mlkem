// Cards, click-to-trace highlighting and the provenance panel.
import { bytesToHex } from '@noble/hashes/utils.js';
import type { ExchangeResult } from './exchange';
import { Q } from './mlkem';
import { type Level, type Ref, type Step, cellName, levels, opAt, refText, upstream } from './trace';

const EMPTY = '点击任意字节或系数，查看它从哪里来';
const MARKS = ['selected', 'src-direct', 'src-indirect'];

let steps: Step[] = [];
let byId = new Map<string, Step>();
let cells = new Map<string, HTMLElement[]>();
let lit: HTMLElement[] = []; // cells currently carrying a MARKS class

const panel = () => document.getElementById('panel')!;

const cellText = (s: Step, v: number) =>
  s.kind === 'bytes' ? v.toString(16).padStart(2, '0') : String(s.centered && v > Q / 2 ? v - Q : v);

const sizeText = (s: Step) => (s.kind === 'bytes' ? `${s.values.length} 字节` : `${s.polys} × 256 个系数`);

const cardHtml = (s: Step) =>
  `<article class="card" id="card-${s.id}"><h3>${s.title}</h3>` +
  `<p class="meta"><span class="fips">${s.fips}</span> · <span class="size">${sizeText(s)}</span>` +
  (s.kind === 'bytes' ? ` <button type="button" class="copy" data-copy="${s.id}">复制</button> <span class="copy-msg" role="status"></span>` : '') +
  `</p>` +
  `<div class="grid" data-block="${s.id}" tabindex="0" aria-label="${s.label} 的格子">` +
  s.values.map((v, i) => `<span class="cell" data-step="${s.id}" data-index="${i}">${cellText(s, v)}</span>`).join('') +
  `</div></article>`;

const COLS = 16; // decision 8: every grid row holds 16 cells
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS };

const setActive = (el: HTMLElement) => {
  el.parentElement!.querySelector('.active')?.classList.remove('active');
  el.classList.add('active');
};

// Scroll only the cell's own grid (its offsetParent); scrollIntoView would move the page too.
function reveal(el: HTMLElement): void {
  const grid = el.parentElement!;
  grid.scrollTop = Math.min(Math.max(grid.scrollTop, el.offsetTop + el.offsetHeight - grid.clientHeight), el.offsetTop);
  grid.scrollLeft = Math.min(Math.max(grid.scrollLeft, el.offsetLeft + el.offsetWidth - grid.clientWidth), el.offsetLeft);
}

export function initView(): void {
  const app = document.getElementById('app')!;
  app.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('.copy');
    if (btn) return void copy(btn);
    const el = (e.target as Element).closest<HTMLElement>('.cell');
    if (!el) return;
    setActive(el);
    select(el.dataset.step!, Number(el.dataset.index));
  });
  // Each grid is one tab stop: arrows move the active cell (clamped), Enter selects it.
  // Keyboard focus scrolls the active cell into view; a click already points at a visible cell, so scrolling would misdirect it.
  app.addEventListener('focusin', (e) => {
    const grid = e.target as HTMLElement;
    if (!grid.matches('.grid')) return;
    if (!grid.querySelector('.active')) setActive(grid.firstElementChild as HTMLElement);
    if (grid.matches(':focus-visible')) reveal(grid.querySelector<HTMLElement>('.active')!);
  });
  app.addEventListener('keydown', (e) => {
    const grid = e.target as HTMLElement;
    if (!grid.matches('.grid')) return;
    const i = Number(grid.querySelector<HTMLElement>('.active')!.dataset.index);
    const move = MOVES[e.key];
    if (e.key === 'Enter') select(grid.dataset.block!, i);
    else if (move) {
      const next = grid.children[Math.min(Math.max(i + move, 0), grid.children.length - 1)] as HTMLElement;
      setActive(next);
      reveal(next);
    } else return;
    e.preventDefault();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') clearSelection();
  });
}

// navigator.clipboard is undefined outside secure contexts; that TypeError lands in the catch too.
async function copy(btn: HTMLButtonElement): Promise<void> {
  const msg = btn.parentElement!.querySelector('.copy-msg')!;
  try {
    await navigator.clipboard.writeText(bytesToHex(Uint8Array.from(byId.get(btn.dataset.copy!)!.values)));
    msg.textContent = '';
    btn.textContent = '已复制';
    setTimeout(() => (btn.textContent = '复制'), 1500);
  } catch {
    msg.textContent = '复制失败，请手动选中';
  }
}

export function render(r: ExchangeResult): void {
  steps = r.steps;
  byId = new Map(steps.map((s) => [s.id, s]));
  for (const box of document.querySelectorAll<HTMLElement>('[data-cards]')) {
    box.innerHTML = steps.filter((s) => s.section === box.dataset.cards).map(cardHtml).join('');
  }
  cells = new Map(steps.map((s) => [s.id, [...document.querySelector(`[data-block="${s.id}"]`)!.children] as HTMLElement[]]));
  clearSelection();
  if (r.input.tamper) {
    const c0 = cells.get('de.c')![0];
    c0.classList.add('tampered');
    c0.title = '已篡改：翻转了最低位';
  }

  const badge = document.getElementById('badge')!;
  badge.textContent = r.mismatches.length ? `不一致：${r.mismatches.join('、')}` : '与 @noble/post-quantum 一致 ✓';
  badge.classList.toggle('mismatch', r.mismatches.length > 0);
  document.getElementById('de-verdict')!.textContent = r.rejected ? 'c′ ≠ c → 隐式拒绝，K = K̄ = J(z‖c)' : 'c′ = c → 采用 K′';
}

export function clearSelection(): void {
  for (const el of lit) el.classList.remove(...MARKS);
  lit = [];
  panel().innerHTML = `<p>${EMPTY}</p>`;
}

export function select(stepId: string, index: number): void {
  clearSelection();
  const step = byId.get(stepId)!;
  const { direct, indirect } = upstream(steps, stepId, index);
  const mark = (refs: Ref[], cls: string) => {
    for (const { step: id, indices } of refs) {
      for (const i of indices) {
        const el = cells.get(id)![i];
        el.classList.add(cls);
        lit.push(el);
      }
    }
  };
  mark([{ step: stepId, indices: [index] }], 'selected');
  mark(direct, 'src-direct');
  mark(indirect, 'src-indirect');
  for (const id of new Set(direct.map((r) => r.step))) reveal(document.querySelector<HTMLElement>(`[data-block="${id}"] .src-direct`)!);

  const name = cellName(step, index);
  if (direct.length === 0) {
    panel().innerHTML = `<p>${name}：输入或常量，没有上游</p>`;
    return;
  }
  const head = `${name} ← ${opAt(step, index)}：${direct.map((r) => refText(byId.get(r.step)!, r.indices)).join('；')}`;
  const chain = levels(steps, stepId, index, [...direct, ...indirect]).map(levelHtml).join('');
  panel().innerHTML = `<p>${head}</p><ol class="chain">${chain}</ol>`;
}

// Input links name the card they lead to; labels alone are ambiguous (Encaps and Decaps both have c and K).
const levelHtml = (level: Level, n: number) =>
  `<li>第 ${n + 1} 级<ul>` +
  level.map(({ step: id, inputs }) => {
    const from = inputs.length ? ` ← ${inputs.map((x) => `<a href="#card-${x}">${byId.get(x)!.label}</a>`).join('、')}` : '（没有上游）';
    return `<li>${byId.get(id)!.title}${from} <a class="jump" href="#card-${id}">跳到</a></li>`;
  }).join('') +
  `</ul></li>`;
