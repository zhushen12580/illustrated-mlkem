// Provenance model: every rendered value is a Step; sources(i) lists the cells cell i was computed from.
export type Ref = { step: string; indices: number[] };
export type Section = 'keygen' | 'encaps' | 'decaps' | 'tls';
export type Step = {
  id: string; section: Section;
  label: string; // symbol, e.g. 't̂', 'ek'
  op: string; // operation that produced it
  parts?: number[]; // op is a ‖ b ‖ …: the length of each part
  title: string;
  fips: string;
  kind: 'bytes' | 'poly';
  values: number[]; // bytes, or polynomial p coefficient c at p*256 + c
  polys?: number; // number of polynomials; Â has 9, ordered i*3+j
  centered?: boolean;
  sources: (i: number) => Ref[];
};

export const range = (start: number, end: number): number[] => Array.from({ length: end - start }, (_, i) => start + i);

// ByteEncode_d: byte b packs bits 8b..8b+7, i.e. coefficients ⌊8b/d⌋..⌊(8b+7)/d⌋.
export const encodeSrc = (d: number, byteIndex: number) =>
  range(Math.floor((8 * byteIndex) / d), Math.floor((8 * byteIndex + 7) / d) + 1);

// ByteDecode_d: coefficient c occupies bits cd..cd+d−1, i.e. bytes ⌊cd/8⌋..⌊(cd+d−1)/8⌋.
export const decodeSrc = (d: number, coefIndex: number) =>
  range(Math.floor((coefIndex * d) / 8), Math.floor((coefIndex * d + d - 1) / 8) + 1);

// The part of a ‖-concatenation that produced cell i; any other op is returned whole.
export function opAt(step: Step, i: number): string {
  if (!step.parts) return step.op;
  const ops = step.op.split(' ‖ ');
  let end = 0;
  for (const [k, len] of step.parts.entries()) if (i < (end += len)) return ops[k];
  return step.op;
}

export function concat(parts: { step: string | null; len: number }[]): (i: number) => Ref[] {
  return (i) => {
    let off = 0;
    for (const { step, len } of parts) {
      if (i < off + len) return step === null ? [] : [{ step, indices: [i - off] }];
      off += len;
    }
    return [];
  };
}

export function upstream(steps: Step[], stepId: string, index: number): { direct: Ref[]; indirect: Ref[] } {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const seen = new Map<string, Set<number>>([[stepId, new Set([index])]]);
  const queue: [string, number][] = [];
  const visit = (refs: Ref[], out: Map<string, number[]>) => {
    for (const { step, indices } of refs) {
      if (!byId.has(step)) continue;
      const s = seen.get(step) ?? seen.set(step, new Set()).get(step)!;
      for (const i of indices) {
        if (s.has(i)) continue;
        s.add(i);
        queue.push([step, i]);
        (out.get(step) ?? out.set(step, []).get(step)!).push(i);
      }
    }
  };
  const direct = new Map<string, number[]>();
  const indirect = new Map<string, number[]>(); // insertion order = BFS first-reach order
  const self = byId.get(stepId);
  if (self) visit(self.sources(index), direct);
  for (let h = 0; h < queue.length; h++) {
    const [id, i] = queue[h];
    visit(byId.get(id)!.sources(i), indirect);
  }
  const refs = (m: Map<string, number[]>) => [...m].map(([step, xs]) => ({ step, indices: xs.sort((a, b) => a - b) }));
  return { direct: refs(direct), indirect: refs(indirect) };
}

export type Level = { step: string; inputs: string[] }[];

// Step-level view of a trace (traced = upstream's direct ++ indirect): each traced step with the traced steps it
// was computed from. A step sits one level past the deepest step it feeds, so d lands after σ, not beside it.
// Walking the steps backwards visits consumers first because a step only reads earlier steps.
export function levels(steps: Step[], stepId: string, index: number, traced: Ref[]): Level[] {
  const cells = new Map<string, number[]>([[stepId, [index]]]);
  for (const r of traced) cells.set(r.step, [...(cells.get(r.step) ?? []), ...r.indices]);
  const inputs = new Map<string, string[]>();
  const depth = new Map([[stepId, 0]]);
  for (const s of [...steps].reverse()) {
    const lv = depth.get(s.id);
    if (lv === undefined) continue;
    const from = [...new Set(cells.get(s.id)!.flatMap((i) => s.sources(i).map((r) => r.step)))].filter((id) => cells.has(id));
    inputs.set(s.id, from);
    for (const id of from) depth.set(id, Math.max(depth.get(id) ?? 0, lv + 1));
  }
  const out: Level[] = [];
  for (const s of steps) {
    const lv = depth.get(s.id);
    if (lv) (out[lv - 1] ??= []).push({ step: s.id, inputs: inputs.get(s.id)! });
  }
  return out;
}

const polyName = (step: Step, p: number) => {
  const n = step.polys ?? step.values.length / 256;
  if (n === 9) return `${step.label}[${Math.floor(p / 3)}][${p % 3}]`;
  return n === 1 ? step.label : `${step.label}[${p}]`;
};

export function cellName(step: Step, index: number): string {
  if (step.kind === 'bytes') return `${step.label}[${index}]`;
  return `${polyName(step, Math.floor(index / 256))} 系数 ${index % 256}`;
}

// Ascending ints → items: runs of ≥3 as 'a–b', shorter runs as single numbers.
function runs(xs: number[]): string[] {
  const out: string[] = [];
  for (let a = 0; a < xs.length; ) {
    let b = a;
    while (b + 1 < xs.length && xs[b + 1] === xs[b] + 1) b++;
    if (b - a >= 2) out.push(`${xs[a]}–${xs[b]}`);
    else out.push(...xs.slice(a, b + 1).map(String));
    a = b + 1;
  }
  return out;
}

export function refText(step: Step, indices: number[]): string {
  const xs = [...indices].sort((a, b) => a - b);
  if (step.kind === 'bytes') return runs(xs).map((r) => `${step.label}[${r}]`).join('、');
  const byPoly = new Map<number, number[]>();
  for (const i of xs) {
    const p = Math.floor(i / 256);
    (byPoly.get(p) ?? byPoly.set(p, []).get(p)!).push(i % 256);
  }
  return [...byPoly].map(([p, cs]) => `${polyName(step, p)} 系数 ${runs(cs).join('、')}`).join('；');
}
