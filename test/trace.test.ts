import { describe, expect, it } from 'vitest';
import { type Step, cellName, concat, decodeSrc, encodeSrc, levels, opAt, range, refText, upstream } from '../src/trace';
import { defaultInput, runExchange } from '../src/exchange';

const T_HAT = 't̂', A_HAT = 'Â', S_HAT = 'ŝ', RHO = 'ρ';

const step = (id: string, kind: Step['kind'], n: number, sources: Step['sources'], label = id, polys?: number): Step => ({
  id, section: 'keygen', label, op: id, title: id, fips: '', kind, values: new Array<number>(n).fill(0), polys, sources,
});

describe('source mappings', () => {
  it('encodeSrc', () => {
    expect(encodeSrc(12, 0)).toEqual([0]);
    expect(encodeSrc(12, 1)).toEqual([0, 1]);
    expect(encodeSrc(12, 2)).toEqual([1]);
    expect(encodeSrc(12, 1151)).toEqual([767]);
    expect(encodeSrc(10, 1)).toEqual([0, 1]);
    expect(encodeSrc(4, 0)).toEqual([0, 1]);
    expect(encodeSrc(1, 3)).toEqual(range(24, 32));
  });

  it('decodeSrc', () => {
    expect(decodeSrc(12, 0)).toEqual([0, 1]);
    expect(decodeSrc(12, 1)).toEqual([1, 2]);
    expect(decodeSrc(10, 3)).toEqual([3, 4]);
    expect(decodeSrc(4, 1)).toEqual([0]);
    expect(decodeSrc(1, 9)).toEqual([1]);
  });

  it('concat', () => {
    const f = concat([{ step: null, len: 4 }, { step: 'a', len: 3 }, { step: 'b', len: 2 }]);
    expect(f(0)).toEqual([]);
    expect(f(4)).toEqual([{ step: 'a', indices: [0] }]);
    expect(f(8)).toEqual([{ step: 'b', indices: [1] }]);
  });
});

describe('upstream', () => {
  const steps: Step[] = [
    step('x', 'bytes', 2, () => []),
    step('y', 'bytes', 2, (i) => [{ step: 'x', indices: [i] }]),
    step('z', 'bytes', 1, () => [{ step: 'y', indices: [1] }, { step: 'y', indices: [1, 0] }]),
    step('w', 'bytes', 1, () => [{ step: 'nope', indices: [0] }, { step: 'z', indices: [0] }]),
  ];

  it('merges direct refs and lists the rest as indirect', () => {
    expect(upstream(steps, 'z', 0)).toEqual({
      direct: [{ step: 'y', indices: [0, 1] }],
      indirect: [{ step: 'x', indices: [0, 1] }],
    });
  });

  it('ignores refs to missing steps', () => {
    const r = upstream(steps, 'w', 0);
    expect(r.direct).toEqual([{ step: 'z', indices: [0] }]);
    expect(r.indirect.map((x) => x.step)).toEqual(['y', 'x']);
  });

  it('returns empty lists for a cell without sources', () => {
    expect(upstream(steps, 'x', 0)).toEqual({ direct: [], indirect: [] });
  });
});

describe('names', () => {
  const ek = step('kg.ek', 'bytes', 1184, () => [], 'ek');
  const tHat = step('kg.tHat', 'poly', 768, () => [], T_HAT, 3);
  const sHat = step('kg.sHat', 'poly', 768, () => [], S_HAT, 3);
  const v = step('en.v', 'poly', 256, () => [], 'v', 1);
  const A = step('kg.A', 'poly', 2304, () => [], A_HAT, 9);
  const rho = step('kg.rho', 'bytes', 32, () => [], RHO);

  it('cellName', () => {
    expect(cellName(ek, 1)).toBe('ek[1]');
    expect(cellName(tHat, 257)).toBe(`${T_HAT}[1] 系数 1`);
    expect(cellName(v, 5)).toBe('v 系数 5');
    expect(cellName(A, 3 * 256 + 2)).toBe(`${A_HAT}[1][0] 系数 2`);
  });

  it('refText', () => {
    expect(refText(ek, range(0, 1152))).toBe('ek[0–1151]');
    expect(refText(ek, [0, 1, 2, 5])).toBe('ek[0–2]、ek[5]');
    expect(refText(rho, [0])).toBe(`${RHO}[0]`);
    expect(refText(tHat, [0, 1])).toBe(`${T_HAT}[0] 系数 0、1`);
    expect(refText(sHat, range(256, 512))).toBe(`${S_HAT}[1] 系数 0–255`);
    expect(refText(tHat, [0, 1, 256, 257])).toBe(`${T_HAT}[0] 系数 0、1；${T_HAT}[1] 系数 0、1`);
  });
});

describe('keygen mapping', () => {
  const { steps } = runExchange(defaultInput());

  it('ek and dk bytes map to exact sources', () => {
    expect(upstream(steps, 'kg.ek', 1).direct).toEqual([{ step: 'kg.tHat', indices: [0, 1] }]);
    expect(upstream(steps, 'kg.ek', 1152).direct).toEqual([{ step: 'kg.rho', indices: [0] }]);
    expect(upstream(steps, 'kg.dk', 2399).direct).toEqual([{ step: 'kg.z', indices: [31] }]);
  });

  it('tHat coefficient maps to the matching NTT pair', () => {
    const src = steps.find((s) => s.id === 'kg.tHat')!.sources(257);
    const of = (id: string) => src.filter((r) => r.step === id).flatMap((r) => r.indices).sort((a, b) => a - b);
    expect(of('kg.A')).toEqual([768, 769, 1024, 1025, 1280, 1281]);
    expect(of('kg.sHat')).toEqual([0, 1, 256, 257, 512, 513]);
    expect(of('kg.eHat')).toEqual([257]);
  });

  it('ek[1] reaches d but not z', () => {
    const ids = upstream(steps, 'kg.ek', 1).indirect.map((r) => r.step);
    expect(ids).toEqual(expect.arrayContaining(['kg.A', 'kg.sHat', 'kg.eHat', 'kg.s', 'kg.e', 'kg.rho', 'kg.sigma', 'kg.d']));
    expect(ids).not.toContain('kg.z');
  });

  it('levels list ek[1] provenance in dependency order, d after sigma', () => {
    const { direct, indirect } = upstream(steps, 'kg.ek', 1);
    expect(levels(steps, 'kg.ek', 1, [...direct, ...indirect])).toEqual([
      [{ step: 'kg.tHat', inputs: ['kg.A', 'kg.sHat', 'kg.eHat'] }],
      [{ step: 'kg.A', inputs: ['kg.rho'] }, { step: 'kg.sHat', inputs: ['kg.s'] }, { step: 'kg.eHat', inputs: ['kg.e'] }],
      [{ step: 'kg.rho', inputs: ['kg.d'] }, { step: 'kg.s', inputs: ['kg.sigma'] }, { step: 'kg.e', inputs: ['kg.sigma'] }],
      [{ step: 'kg.sigma', inputs: ['kg.d'] }],
      [{ step: 'kg.d', inputs: [] }],
    ]);
  });
});

describe('encaps/decaps mapping', () => {
  const { steps } = runExchange(defaultInput());
  const tampered = runExchange({ ...defaultInput(), tamper: true }).steps;
  const direct = (id: string, i: number, ss = steps) => upstream(ss, id, i).direct;
  const of = (refs: { step: string; indices: number[] }[], id: string) => refs.find((r) => r.step === id)?.indices;

  it('c bytes map to u and v coefficients', () => {
    expect(direct('en.c', 0)).toEqual([{ step: 'en.u', indices: [0] }]);
    expect(direct('en.c', 960)).toEqual([{ step: 'en.v', indices: [0, 1] }]);
  });

  it('u coefficient maps to the transposed column of A, all of yHat and e1', () => {
    const src = direct('en.u', 0);
    expect(of(src, 'kg.A')).toEqual([...range(0, 256), ...range(768, 1024), ...range(1536, 1792)]);
    expect(of(src, 'en.yHat')).toEqual(range(0, 768));
    expect(of(src, 'en.e1')).toEqual([0]);
  });

  it('w uses sHat bytes from dk', () => {
    expect(of(direct('de.w', 0), 'kg.dk')).toEqual(range(0, 1152));
  });

  it('Kbar comes from z in dk and the whole received c', () => {
    expect(direct('de.Kbar', 0)).toEqual([
      { step: 'kg.dk', indices: range(2368, 2400) },
      { step: 'de.c', indices: range(0, 1088) },
    ]);
  });

  it('final K follows the rejection branch', () => {
    expect(direct('de.K', 0)).toEqual([{ step: 'de.Kprime', indices: [0] }]);
    expect(direct('de.K', 0, tampered)).toEqual([{ step: 'de.Kbar', indices: [0] }]);
  });

  it('upstream from de.K is fast and reaches d', () => {
    const t0 = performance.now();
    const r = upstream(steps, 'de.K', 0);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.indirect.map((x) => x.step)).toContain('kg.d');
  });

  // levels() relies on this: walking the steps backwards visits every consumer before its inputs.
  it('every step reads only earlier steps', () => {
    for (const ss of [steps, tampered]) {
      const pos = new Map(ss.map((s, n) => [s.id, n]));
      for (const [n, s] of ss.entries()) {
        const read = new Set(s.values.flatMap((_, i) => s.sources(i).map((r) => r.step)));
        for (const id of read) expect(pos.get(id), `${s.id} reads ${id}`).toBeLessThan(n);
      }
    }
  });

  it('levels put every input after all of its consumers', () => {
    const { direct, indirect } = upstream(steps, 'de.K', 0);
    const lv = levels(steps, 'de.K', 0, [...direct, ...indirect]);
    const at = new Map(lv.flatMap((l, n) => l.map((x) => [x.step, n] as const)));
    expect([...at.keys()].sort()).toEqual([...new Set([...direct, ...indirect].map((r) => r.step))].sort());
    for (const l of lv) for (const { step, inputs } of l) for (const x of inputs) expect(at.get(x)!).toBeGreaterThan(at.get(step)!);
    expect(lv.at(-1)!.map((x) => x.step)).toContain('kg.d');
    // m′ is a direct source of c′ but also feeds r′, so it sits below r′.
    const cp = upstream(steps, 'de.cPrime', 0);
    const cpAt = new Map(levels(steps, 'de.cPrime', 0, [...cp.direct, ...cp.indirect]).flatMap((l, n) => l.map((x) => [x.step, n] as const)));
    expect(cpAt.get('de.m')).toBeGreaterThan(cpAt.get('de.rPrime')!);
  });
});

describe('opAt', () => {
  const { steps } = runExchange(defaultInput());
  const byId = new Map(steps.map((s) => [s.id, s]));
  const at = (id: string, i: number) => opAt(byId.get(id)!, i);

  it('names only the concatenated part that produced the byte', () => {
    expect(at('kg.ek', 1)).toBe('ByteEncode₁₂(t̂)');
    expect(at('kg.ek', 1152)).toBe('ρ');
    expect(at('kg.dk', 0)).toBe('dk_PKE');
    expect(at('kg.dk', 1152)).toBe('ek');
    expect(at('kg.dk', 2336)).toBe('H(ek)');
    expect(at('kg.dk', 2399)).toBe('z');
    expect(at('en.c', 959)).toBe('ByteEncode₁₀(Compress₁₀(u))');
    expect(at('en.c', 960)).toBe('ByteEncode₄(Compress₄(v))');
    expect(at('tls.keyShare', 4)).toBe('ek');
    expect(at('tls.keyShare', 1219)).toBe('X25519 公钥');
    expect(at('kg.tHat', 0)).toBe('Â∘ŝ + ê');
  });

  it('every concatenation lists part lengths that cover its values', () => {
    const cats = steps.filter((s) => s.op.includes(' ‖ '));
    expect(cats.map((s) => s.id)).toEqual(['kg.ek', 'kg.dk', 'en.c', 'tls.keyShare']);
    for (const s of cats) {
      expect(s.parts?.length, s.id).toBe(s.op.split(' ‖ ').length);
      expect(s.parts!.reduce((a, b) => a + b), s.id).toBe(s.values.length);
    }
  });
});

describe('tls mapping', () => {
  const { steps } = runExchange(defaultInput());

  it('keyShare bytes map to ek and the X25519 public key; the header has no source', () => {
    expect(upstream(steps, 'tls.keyShare', 4).direct).toEqual([{ step: 'kg.ek', indices: [0] }]);
    expect(upstream(steps, 'tls.keyShare', 1219).direct).toEqual([{ step: 'tls.xPub', indices: [31] }]);
    expect(upstream(steps, 'tls.keyShare', 0).direct).toEqual([]);
  });
});
