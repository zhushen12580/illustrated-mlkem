import { describe, expect, it } from 'vitest';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import keygenVec from './vectors/acvp-mlkem768-keygen.json';
import { Q, byteDecode, byteEncode, invNtt, keygen, multiplyNtts, ntt } from '../src/mlkem';

const range = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));

function schoolbook(a: number[], b: number[]): number[] {
  const r = new Array<number>(256).fill(0);
  for (let i = 0; i < 256; i++)
    for (let j = 0; j < 256; j++) {
      const k = i + j, p = a[i] * b[j];
      if (k < 256) r[k] = (r[k] + p) % Q;
      else r[k - 256] = (r[k - 256] - (p % Q) + Q) % Q;
    }
  return r;
}

describe('primitives', () => {
  it('ntt round trip', () => {
    const f = range(256, (i) => (17 * i + 5) % Q);
    expect(invNtt(ntt(f))).toEqual(f);
  });

  it('multiplyNtts equals negacyclic schoolbook product', () => {
    const a = range(256, (i) => (i * i + 1) % Q);
    const b = range(256, (i) => (3 * i + 7) % Q);
    expect(invNtt(multiplyNtts(ntt(a), ntt(b)))).toEqual(schoolbook(a, b));
  });

  it.each([1, 4, 10, 12])('byteEncode/byteDecode round trip d=%i', (d) => {
    const f = range(256, (i) => ((37 * i) % 2 ** d) % (d === 12 ? Q : 2 ** d));
    const enc = byteEncode(d, f);
    expect(enc.length).toBe(32 * d);
    expect(byteDecode(d, enc)).toEqual(f);
  });

  it('byteDecode 12 reduces mod q', () => {
    expect(byteDecode(12, new Uint8Array(384).fill(0xff))).toEqual(new Array(256).fill(766));
  });
});

const kgCases = keygenVec.tests.map((t) => ({ ...t, ek: t.ek.toLowerCase(), dk: t.dk.toLowerCase() }));

describe('acvp keygen', () => {
  it.each(kgCases)('tcId $tcId', ({ d, z, ek, dk }) => {
    const r = keygen(hexToBytes(d), hexToBytes(z));
    expect(bytesToHex(r.ek)).toBe(ek);
    expect(bytesToHex(r.dk)).toBe(dk);
  });
});

describe('noble agrees with acvp keygen', () => {
  it.each(kgCases)('tcId $tcId', ({ d, z, ek }) => {
    const { publicKey } = ml_kem768.keygen(concatBytes(hexToBytes(d), hexToBytes(z)));
    expect(bytesToHex(publicKey)).toBe(ek);
  });
});
