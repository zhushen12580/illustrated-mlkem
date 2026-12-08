// ML-KEM-768 per FIPS 203. Teaching implementation: not constant-time, do not use in production.
import { sha3_256, sha3_512, shake128, shake256 } from '@noble/hashes/sha3.js';
import { concatBytes } from '@noble/hashes/utils.js';
import { type Ref, type Section, type Step, concat, decodeSrc, encodeSrc, range } from './trace';

export const Q = 3329, K = 3;
const ETA1 = 2, ETA2 = 2, DU = 10, DV = 4;
export type Poly = number[]; // 256 coefficients in [0, Q)

const mod = (a: number) => ((a % Q) + Q) % Q;
const idx = [...Array(K).keys()];
const polys = (flat: number[]): Poly[] => idx.map((i) => flat.slice(256 * i, 256 * i + 256));
const bitRev7 = (i: number) => {
  let r = 0;
  for (let b = 0; b < 7; b++) r |= ((i >> b) & 1) << (6 - b);
  return r;
};
const pow17 = (e: number) => {
  let r = 1;
  for (let i = 0; i < e; i++) r = (r * 17) % Q;
  return r;
};
const ZETAS = Array.from({ length: 128 }, (_, i) => pow17(bitRev7(i)));
const GAMMAS = Array.from({ length: 128 }, (_, i) => pow17(2 * bitRev7(i) + 1));

const G = (x: Uint8Array) => {
  const h = sha3_512(x);
  return [h.slice(0, 32), h.slice(32)] as const;
};
const H = (x: Uint8Array) => sha3_256(x);
const J = (x: Uint8Array) => shake256(x, { dkLen: 32 });
const prf = (eta: number, s: Uint8Array, b: number) => shake256(concatBytes(s, Uint8Array.of(b)), { dkLen: 64 * eta });
const polyAdd = (a: Poly, b: Poly): Poly => a.map((x, i) => (x + b[i]) % Q);
const polySub = (a: Poly, b: Poly): Poly => a.map((x, i) => mod(x - b[i]));
// Σ_j a[j] ∘ b[j] in the NTT domain
const dot = (a: Poly[], b: Poly[]): Poly =>
  a.reduce((acc, x, j) => polyAdd(acc, multiplyNtts(x, b[j])), new Array<number>(256).fill(0));
// Â flattened as i*K+j, seed ρ‖j‖i
const sampleMatrix = (rho: Uint8Array) =>
  idx.flatMap((i) => idx.map((j) => sampleNtt(concatBytes(rho, Uint8Array.of(j, i)))));

// Alg. 9
export function ntt(f: Poly): Poly {
  const a = f.slice();
  let k = 1;
  for (let len = 128; len >= 2; len >>= 1)
    for (let start = 0; start < 256; start += 2 * len) {
      const zeta = ZETAS[k++];
      for (let j = start; j < start + len; j++) {
        const t = (zeta * a[j + len]) % Q;
        a[j + len] = mod(a[j] - t);
        a[j] = (a[j] + t) % Q;
      }
    }
  return a;
}

// Alg. 10
export function invNtt(f: Poly): Poly {
  const a = f.slice();
  let k = 127;
  for (let len = 2; len <= 128; len <<= 1)
    for (let start = 0; start < 256; start += 2 * len) {
      const zeta = ZETAS[k--];
      for (let j = start; j < start + len; j++) {
        const t = a[j];
        a[j] = (t + a[j + len]) % Q;
        a[j + len] = (zeta * mod(a[j + len] - t)) % Q;
      }
    }
  return a.map((x) => (x * 3303) % Q);
}

// Alg. 11 + Alg. 12
export function multiplyNtts(f: Poly, g: Poly): Poly {
  const h: Poly = new Array(256);
  for (let i = 0; i < 128; i++) {
    const [a0, a1, b0, b1] = [f[2 * i], f[2 * i + 1], g[2 * i], g[2 * i + 1]];
    h[2 * i] = (a0 * b0 + ((a1 * b1) % Q) * GAMMAS[i]) % Q;
    h[2 * i + 1] = (a0 * b1 + a1 * b0) % Q;
  }
  return h;
}

// Alg. 5, little-endian bit order; coeffs may be several polynomials flattened
export function byteEncode(d: number, coeffs: number[]): Uint8Array {
  const out = new Uint8Array((coeffs.length * d) / 8);
  coeffs.forEach((a, i) => {
    for (let j = 0; j < d; j++) {
      const bit = i * d + j;
      out[bit >> 3] |= ((a >> j) & 1) << (bit & 7);
    }
  });
  return out;
}

// Alg. 6; d = 12 reduces mod q
export function byteDecode(d: number, bytes: Uint8Array): number[] {
  const m = d === 12 ? Q : 1 << d;
  return Array.from({ length: (bytes.length * 8) / d }, (_, i) => {
    let a = 0;
    for (let j = 0; j < d; j++) {
      const bit = i * d + j;
      a |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << j;
    }
    return a % m;
  });
}

// Alg. 7; seed = ρ‖j‖i
export function sampleNtt(seed34: Uint8Array): Poly {
  const xof = shake128.create().update(seed34);
  const a: Poly = [];
  while (a.length < 256) {
    const c = xof.xof(168);
    for (let i = 0; i < 168 && a.length < 256; i += 3) {
      const d1 = c[i] + 256 * (c[i + 1] & 15);
      const d2 = (c[i + 1] >> 4) + 16 * c[i + 2];
      if (d1 < Q) a.push(d1);
      if (d2 < Q && a.length < 256) a.push(d2);
    }
  }
  return a;
}

// Alg. 8
export function samplePolyCbd(eta: number, bytes: Uint8Array): Poly {
  const bit = (k: number) => (bytes[k >> 3] >> (k & 7)) & 1;
  return Array.from({ length: 256 }, (_, i) => {
    let x = 0, y = 0;
    for (let j = 0; j < eta; j++) {
      x += bit(2 * i * eta + j);
      y += bit(2 * i * eta + eta + j);
    }
    return mod(x - y);
  });
}

// §4.2.1, Eq. 4.7 / 4.8
export function compress(d: number, x: number): number {
  return Math.floor((x * 2 ** (d + 1) + Q) / (2 * Q)) % 2 ** d;
}

export function decompress(d: number, y: number): number {
  return Math.floor((y * 2 * Q + 2 ** d) / 2 ** (d + 1));
}

export type Recorder = (s: Step) => void;

const SECTION: Record<string, Section> = { kg: 'keygen', en: 'encaps', de: 'decaps' };
const none = (): Ref[] => [];
const whole = (step: string, n: number) => {
  const r = [{ step, indices: range(0, n) }];
  return () => r;
};
const perPoly = (step: string) => {
  const r = idx.map((p) => [{ step, indices: range(256 * p, 256 * p + 256) }]);
  return (i: number) => r[i >> 8];
};
// Inputs (sources === none) are titled 「label：op」, derived values 「label = op」.
function mkStep(
  id: string, label: string, op: string, fips: string, values: Uint8Array | Poly[], sources: Step['sources'], centered?: boolean,
): Step {
  const bytes = values instanceof Uint8Array;
  return {
    id, section: SECTION[id.slice(0, 2)], label, op, fips, sources, centered,
    title: sources === none ? `${label}：${op}` : `${label} = ${op}`,
    kind: bytes ? 'bytes' : 'poly',
    values: bytes ? [...values] : values.flat(),
    polys: bytes ? undefined : values.length,
  };
}

// t̂ coefficient pair (c0, c0+1) of row p = Σ_l Â[p][l] ∘ ŝ[l] on the same pair, plus ê at the same index.
const tHatSrc = (i: number): Ref[] => {
  const p = i >> 8, c0 = i & 254;
  const pair = (base: number) => [base + c0, base + c0 + 1];
  return [
    { step: 'kg.A', indices: idx.flatMap((l) => pair((p * K + l) * 256)) },
    { step: 'kg.sHat', indices: idx.flatMap((l) => pair(l * 256)) },
    { step: 'kg.eHat', indices: [i] },
  ];
};

// Alg. 16 → Alg. 13
export function keygen(d: Uint8Array, z: Uint8Array, rec?: Recorder): { ek: Uint8Array; dk: Uint8Array } {
  const [rho, sigma] = G(concatBytes(d, Uint8Array.of(K)));
  const A = sampleMatrix(rho);
  const s = idx.map((i) => samplePolyCbd(ETA1, prf(ETA1, sigma, i)));
  const e = idx.map((i) => samplePolyCbd(ETA1, prf(ETA1, sigma, K + i)));
  const sHat = s.map(ntt), eHat = e.map(ntt);
  const tHat = idx.map((i) => idx.reduce((acc, j) => polyAdd(acc, multiplyNtts(A[i * K + j], sHat[j])), eHat[i]));
  const ek = concatBytes(byteEncode(12, tHat.flat()), rho);
  const dkPke = byteEncode(12, sHat.flat()), h = H(ek);
  const dk = concatBytes(dkPke, ek, h, z);
  if (rec) {
    const ofD = whole('kg.d', 32), ofSigma = whole('kg.sigma', 32);
    [
      mkStep('kg.d', 'd', '32 字节随机种子', 'Alg. 19 第 1 行', d, none),
      mkStep('kg.z', 'z', '32 字节随机种子（隐式拒绝用）', 'Alg. 19 第 2 行', z, none),
      mkStep('kg.rho', 'ρ', 'G(d‖k) 的前 32 字节', 'Alg. 13 第 1 行', rho, ofD),
      mkStep('kg.sigma', 'σ', 'G(d‖k) 的后 32 字节', 'Alg. 13 第 1 行', sigma, ofD),
      mkStep('kg.A', 'Â', 'SampleNTT(ρ‖j‖i)', 'Alg. 13 第 5 行', A, whole('kg.rho', 32)),
      mkStep('kg.s', 's', 'SamplePolyCBD₂(PRF₂(σ, N))', 'Alg. 13 第 9 行', s, ofSigma, true),
      mkStep('kg.e', 'e', 'SamplePolyCBD₂(PRF₂(σ, N))', 'Alg. 13 第 13 行', e, ofSigma, true),
      mkStep('kg.sHat', 'ŝ', 'NTT(s)', 'Alg. 13 第 16 行', sHat, perPoly('kg.s')),
      mkStep('kg.eHat', 'ê', 'NTT(e)', 'Alg. 13 第 17 行', eHat, perPoly('kg.e')),
      mkStep('kg.tHat', 't̂', 'Â∘ŝ + ê', 'Alg. 13 第 18 行', tHat, tHatSrc),
      { ...mkStep('kg.ek', 'ek', 'ByteEncode₁₂(t̂) ‖ ρ', 'Alg. 13 第 19 行', ek, (i) =>
        i < 1152 ? [{ step: 'kg.tHat', indices: encodeSrc(12, i) }] : [{ step: 'kg.rho', indices: [i - 1152] }]), parts: [1152, 32] },
      mkStep('kg.dkPke', 'dk_PKE', 'ByteEncode₁₂(ŝ)', 'Alg. 13 第 20 行', dkPke, (i) =>
        [{ step: 'kg.sHat', indices: encodeSrc(12, i) }]),
      mkStep('kg.h', 'H(ek)', 'SHA3-256(ek)', 'Alg. 16 第 3 行', h, whole('kg.ek', 1184)),
      { ...mkStep('kg.dk', 'dk', 'dk_PKE ‖ ek ‖ H(ek) ‖ z', 'Alg. 16 第 3 行', dk, concat([
        { step: 'kg.dkPke', len: 1152 }, { step: 'kg.ek', len: 1184 }, { step: 'kg.h', len: 32 }, { step: 'kg.z', len: 32 },
      ])), parts: [1152, 1184, 32, 32] },
    ].forEach(rec);
  }
  return { ek, dk };
}

// Alg. 14; returns the intermediates so encaps can record them
function pkeEncrypt(ek: Uint8Array, m: Uint8Array, r: Uint8Array) {
  const tHat = polys(byteDecode(12, ek.subarray(0, 384 * K)));
  const A = sampleMatrix(ek.subarray(384 * K));
  const y = idx.map((i) => samplePolyCbd(ETA1, prf(ETA1, r, i)));
  const e1 = idx.map((i) => samplePolyCbd(ETA2, prf(ETA2, r, K + i)));
  const e2 = samplePolyCbd(ETA2, prf(ETA2, r, 2 * K));
  const yHat = y.map(ntt);
  const u = idx.map((i) => polyAdd(invNtt(dot(idx.map((j) => A[j * K + i]), yHat)), e1[i]));
  const mu = byteDecode(1, m).map((b) => decompress(1, b));
  const v = polyAdd(polyAdd(invNtt(dot(tHat, yHat)), e2), mu);
  const c1 = byteEncode(DU, u.flat().map((x) => compress(DU, x)));
  const c2 = byteEncode(DV, v.map((x) => compress(DV, x)));
  return { c: concatBytes(c1, c2), y, e1, e2, yHat, u, mu, v };
}

// Alg. 15; returns the intermediates so decaps can record them
function pkeDecrypt(dkPke: Uint8Array, c: Uint8Array) {
  const c1Len = 32 * DU * K;
  const u = polys(byteDecode(DU, c.subarray(0, c1Len)).map((y) => decompress(DU, y)));
  const v = byteDecode(DV, c.subarray(c1Len)).map((y) => decompress(DV, y));
  const sHat = polys(byteDecode(12, dkPke));
  const w = polySub(v, invNtt(dot(sHat, u.map(ntt))));
  return { m: byteEncode(1, w.map((x) => compress(1, x))), u, v, w };
}

// u row p = NTT⁻¹(Σ_l Â[l][p] ∘ ŷ[l]) + e1[p]: the transposed column of Â, all of ŷ (NTT⁻¹ mixes), e1 at the same index.
const uSrc = (() => {
  const yHat = { step: 'en.yHat', indices: range(0, 768) };
  const cols = idx.map((p) => ({ step: 'kg.A', indices: idx.flatMap((l) => range((l * K + p) * 256, (l * K + p) * 256 + 256)) }));
  return (i: number): Ref[] => [cols[i >> 8], yHat, { step: 'en.e1', indices: [i] }];
})();

// Alg. 17
export function encaps(ek: Uint8Array, m: Uint8Array, rec?: Recorder): { K: Uint8Array; c: Uint8Array } {
  const [key, r] = G(concatBytes(m, H(ek)));
  const { c, y, e1, e2, yHat, u, mu, v } = pkeEncrypt(ek, m, r);
  if (rec) {
    const ofMH = () => [{ step: 'en.m', indices: range(0, 32) }, { step: 'kg.h', indices: range(0, 32) }];
    const ofR = whole('en.r', 32);
    const vShared = [{ step: 'kg.ek', indices: range(0, 1152) }, { step: 'en.yHat', indices: range(0, 768) }];
    [
      mkStep('en.m', 'm', '32 字节随机消息', 'Alg. 20 第 1 行', m, none),
      mkStep('en.K', 'K', 'G(m‖H(ek)) 的前 32 字节', 'Alg. 17 第 1 行', key, ofMH),
      mkStep('en.r', 'r', 'G(m‖H(ek)) 的后 32 字节', 'Alg. 17 第 1 行', r, ofMH),
      mkStep('en.y', 'y', 'SamplePolyCBD₂(PRF₂(r, N))', 'Alg. 14 第 10 行', y, ofR, true),
      mkStep('en.e1', 'e1', 'SamplePolyCBD₂(PRF₂(r, N))', 'Alg. 14 第 14 行', e1, ofR, true),
      mkStep('en.e2', 'e2', 'SamplePolyCBD₂(PRF₂(r, N))', 'Alg. 14 第 17 行', [e2], ofR, true),
      mkStep('en.yHat', 'ŷ', 'NTT(y)', 'Alg. 14 第 18 行', yHat, perPoly('en.y')),
      mkStep('en.u', 'u', 'NTT⁻¹(Âᵀ∘ŷ) + e1', 'Alg. 14 第 19 行', u, uSrc),
      mkStep('en.mu', 'μ', 'Decompress₁(ByteDecode₁(m))', 'Alg. 14 第 20 行', [mu], (i) =>
        [{ step: 'en.m', indices: decodeSrc(1, i) }]),
      mkStep('en.v', 'v', 'NTT⁻¹(t̂ᵀ∘ŷ) + e2 + μ', 'Alg. 14 第 21 行', [v], (i) =>
        [...vShared, { step: 'en.e2', indices: [i] }, { step: 'en.mu', indices: [i] }]),
      { ...mkStep('en.c', 'c', 'ByteEncode₁₀(Compress₁₀(u)) ‖ ByteEncode₄(Compress₄(v))', 'Alg. 14 第 22–24 行', c, (i) =>
        i < 960 ? [{ step: 'en.u', indices: encodeSrc(10, i) }] : [{ step: 'en.v', indices: encodeSrc(4, i - 960) }]), parts: [960, 128] },
    ].forEach(rec);
  }
  return { K: key, c };
}

// Alg. 18; c′ ≠ c → implicit rejection K̄ = J(z‖c)
export function decaps(dk: Uint8Array, c: Uint8Array, rec?: Recorder): Uint8Array {
  const dkPke = dk.subarray(0, 1152), ek = dk.subarray(1152, 2336);
  const h = dk.subarray(2336, 2368), z = dk.subarray(2368, 2400);
  const { m: mPrime, u, v, w } = pkeDecrypt(dkPke, c);
  const [kPrime, rPrime] = G(concatBytes(mPrime, h));
  const kBar = J(concatBytes(z, c));
  const cPrime = pkeEncrypt(ek, mPrime, rPrime).c; // re-encryption is not recorded
  const same = c.length === cPrime.length && c.every((b, i) => b === cPrime[i]);
  const key = same ? kPrime : kBar;
  if (rec) {
    const dkPart = (a: number, b: number) => ({ step: 'kg.dk', indices: range(a, b) });
    const wShared = [{ step: 'de.u', indices: range(0, 768) }, dkPart(0, 1152)];
    const ofMh = () => [{ step: 'de.m', indices: range(0, 32) }, dkPart(2336, 2368)];
    const kBarSrc = [dkPart(2368, 2400), { step: 'de.c', indices: range(0, c.length) }];
    const cPrimeSrc = [{ step: 'de.m', indices: range(0, 32) }, { step: 'de.rPrime', indices: range(0, 32) }, dkPart(1152, 2336)];
    const chosen = same ? 'de.Kprime' : 'de.Kbar';
    [
      { ...mkStep('de.c', 'c', '收到的密文（可篡改）', 'Alg. 18 输入', c, (i) => [{ step: 'en.c', indices: [i] }]),
        title: 'c：收到的密文（可篡改）' },
      mkStep('de.u', 'u′', 'Decompress₁₀(ByteDecode₁₀(c1))', 'Alg. 15 第 3 行', u, (i) =>
        [{ step: 'de.c', indices: decodeSrc(10, i) }]),
      mkStep('de.v', 'v′', 'Decompress₄(ByteDecode₄(c2))', 'Alg. 15 第 4 行', [v], (i) =>
        [{ step: 'de.c', indices: decodeSrc(4, i).map((b) => 960 + b) }]),
      mkStep('de.w', 'w', 'v′ − NTT⁻¹(ŝᵀ∘NTT(u′))', 'Alg. 15 第 6 行', [w], (i) =>
        [{ step: 'de.v', indices: [i] }, ...wShared]),
      mkStep('de.m', 'm′', 'ByteEncode₁(Compress₁(w))', 'Alg. 15 第 7 行', mPrime, (i) =>
        [{ step: 'de.w', indices: encodeSrc(1, i) }]),
      mkStep('de.Kprime', 'K′', 'G(m′‖h) 的前 32 字节', 'Alg. 18 第 6 行', kPrime, ofMh),
      mkStep('de.rPrime', 'r′', 'G(m′‖h) 的后 32 字节', 'Alg. 18 第 6 行', rPrime, ofMh),
      mkStep('de.Kbar', 'K̄', 'J(z‖c)', 'Alg. 18 第 7 行', kBar, () => kBarSrc),
      mkStep('de.cPrime', 'c′', 'K-PKE.Encrypt(ek, m′, r′)', 'Alg. 18 第 8 行', cPrime, () => cPrimeSrc),
      mkStep('de.K', 'K', 'c′ = c ? K′ : K̄', 'Alg. 18 第 9–12 行', key, (i) => [{ step: chosen, indices: [i] }]),
    ].forEach(rec);
  }
  return key;
}
