// ML-KEM-768 per FIPS 203. Teaching implementation: not constant-time, do not use in production.
import { sha3_256, sha3_512, shake128, shake256 } from '@noble/hashes/sha3.js';
import { concatBytes } from '@noble/hashes/utils.js';

export const Q = 3329, K = 3;
const ETA1 = 2;
export type Poly = number[]; // 256 coefficients in [0, Q)

const mod = (a: number) => ((a % Q) + Q) % Q;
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
const prf = (s: Uint8Array, b: number) => shake256(concatBytes(s, Uint8Array.of(b)), { dkLen: 64 * ETA1 });
const polyAdd = (a: Poly, b: Poly): Poly => a.map((x, i) => (x + b[i]) % Q);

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

// Alg. 16 → Alg. 13
export function keygen(d: Uint8Array, z: Uint8Array): { ek: Uint8Array; dk: Uint8Array } {
  const [rho, sigma] = G(concatBytes(d, Uint8Array.of(K)));
  const idx = [...Array(K).keys()];
  const A = idx.flatMap((i) => idx.map((j) => sampleNtt(concatBytes(rho, Uint8Array.of(j, i)))));
  const s = idx.map((i) => samplePolyCbd(ETA1, prf(sigma, i)));
  const e = idx.map((i) => samplePolyCbd(ETA1, prf(sigma, K + i)));
  const sHat = s.map(ntt), eHat = e.map(ntt);
  const tHat = idx.map((i) => idx.reduce((acc, j) => polyAdd(acc, multiplyNtts(A[i * K + j], sHat[j])), eHat[i]));
  const ek = concatBytes(byteEncode(12, tHat.flat()), rho);
  const dk = concatBytes(byteEncode(12, sHat.flat()), ek, H(ek), z);
  return { ek, dk };
}
