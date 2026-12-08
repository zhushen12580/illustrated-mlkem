import { describe, expect, it } from 'vitest';
import { shake256 } from '@noble/hashes/sha3.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import keygenVec from './vectors/acvp-mlkem768-keygen.json';
import encapDecapVec from './vectors/acvp-mlkem768-encapdecap.json';
import {
  Q, byteDecode, byteEncode, compress, decaps, decompress, encaps, invNtt, keygen, multiplyNtts, ntt,
} from '../src/mlkem';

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

  it('compress/decompress spot values', () => {
    expect([compress(1, 832), compress(1, 833), compress(1, 2496), compress(1, 2497)]).toEqual([0, 1, 1, 0]);
    expect(compress(10, 3328)).toBe(0);
    expect(compress(4, 1665)).toBe(8);
    expect([decompress(1, 1), decompress(10, 512), decompress(1, 0)]).toEqual([1665, 1665, 0]);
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

describe('acvp encapsulation', () => {
  it.each(encapDecapVec.encapsulation)('tcId $tcId', ({ ek, m, c, k }) => {
    const r = encaps(hexToBytes(ek), hexToBytes(m));
    expect(bytesToHex(r.c)).toBe(c.toLowerCase());
    expect(bytesToHex(r.K)).toBe(k.toLowerCase());
  });
});

describe('acvp decapsulation incl. implicit rejection', () => {
  it.each(encapDecapVec.decapsulation)('tcId $tcId $reason', ({ dk, c, k }) => {
    expect(bytesToHex(decaps(hexToBytes(dk), hexToBytes(c)))).toBe(k.toLowerCase());
  });
});

describe('noble cross-check', () => {
  it('noble cross-check 100 deterministic seeds', () => {
    for (let i = 0; i < 100; i++) {
      const seed = shake256(concatBytes(utf8ToBytes('illustrated-mlkem'), Uint8Array.of(i)), { dkLen: 96 });
      const [d, z, m] = [seed.slice(0, 32), seed.slice(32, 64), seed.slice(64, 96)];
      const ours = keygen(d, z);
      const theirs = ml_kem768.keygen(concatBytes(d, z));
      expect(bytesToHex(ours.ek)).toBe(bytesToHex(theirs.publicKey));
      expect(bytesToHex(ours.dk)).toBe(bytesToHex(theirs.secretKey));
      const enc = encaps(ours.ek, m);
      const nEnc = ml_kem768.encapsulate(theirs.publicKey, m);
      expect(bytesToHex(enc.c)).toBe(bytesToHex(nEnc.cipherText));
      expect(bytesToHex(enc.K)).toBe(bytesToHex(nEnc.sharedSecret));
      expect(bytesToHex(decaps(ours.dk, enc.c))).toBe(bytesToHex(enc.K));
      expect(bytesToHex(ml_kem768.decapsulate(enc.c, theirs.secretKey))).toBe(bytesToHex(enc.K));
      const bad = enc.c.slice();
      bad[0] ^= 1;
      const rejected = decaps(ours.dk, bad);
      expect(bytesToHex(rejected)).toBe(bytesToHex(ml_kem768.decapsulate(bad, theirs.secretKey)));
      expect(bytesToHex(rejected)).not.toBe(bytesToHex(enc.K));
    }
  });
});
