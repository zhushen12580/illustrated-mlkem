import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import keygenVec from './vectors/acvp-mlkem768-keygen.json';
import encapDecapVec from './vectors/acvp-mlkem768-encapdecap.json';
import { DEFAULT, X25519_PRIV, X25519_PUB, crossCheck, defaultInput, parseSeed, runExchange } from '../src/exchange';
import { decaps, encaps, keygen } from '../src/mlkem';

const kgCase = keygenVec.tests.find((t) => t.tcId === DEFAULT.keygenTcId)!;
const enCase = encapDecapVec.encapsulation.find((t) => t.tcId === DEFAULT.mTcId)!;

describe('exchange', () => {
  it('DEFAULT matches ACVP', () => {
    expect(DEFAULT.keygenTcId).toBe(26);
    expect(DEFAULT.mTcId).toBe(26);
    expect(DEFAULT.d).toBe(kgCase.d.toLowerCase());
    expect(DEFAULT.z).toBe(kgCase.z.toLowerCase());
    expect(DEFAULT.m).toBe(enCase.m.toLowerCase());
  });

  it('keygen steps', () => {
    const r = runExchange(defaultInput());
    const kg = r.steps.filter((s) => s.section === 'keygen');
    expect(kg.map((s) => s.id)).toEqual([
      'kg.d', 'kg.z', 'kg.rho', 'kg.sigma', 'kg.A', 'kg.s', 'kg.e',
      'kg.sHat', 'kg.eHat', 'kg.tHat', 'kg.ek', 'kg.dkPke', 'kg.h', 'kg.dk',
    ]);
    expect(kg.map((s) => s.values.length)).toEqual([32, 32, 32, 32, 2304, 768, 768, 768, 768, 768, 1184, 1152, 32, 2400]);
    const byId = (id: string) => kg.find((s) => s.id === id)!;
    expect(byId('kg.ek').values).toEqual([...r.ek]);
    expect(bytesToHex(r.ek)).toBe(kgCase.ek.toLowerCase());
    expect(byId('kg.dk').values).toEqual([...r.dk]);
    for (const id of ['kg.s', 'kg.e']) expect(byId(id).values.every((v) => [0, 1, 2, 3327, 3328].includes(v))).toBe(true);
    expect(byId('kg.tHat').fips).toBe('Alg. 13 第 18 行');
  });

  it('encaps/decaps steps', () => {
    const r = runExchange(defaultInput());
    const ids = (section: string) => r.steps.filter((s) => s.section === section).map((s) => s.id);
    expect(ids('encaps')).toEqual(['en.m', 'en.K', 'en.r', 'en.y', 'en.e1', 'en.e2', 'en.yHat', 'en.u', 'en.mu', 'en.v', 'en.c']);
    expect(ids('decaps')).toEqual([
      'de.c', 'de.u', 'de.v', 'de.w', 'de.m', 'de.Kprime', 'de.rPrime', 'de.Kbar', 'de.cPrime', 'de.K',
    ]);
    const values = (id: string) => r.steps.find((s) => s.id === id)!.values;
    expect(values('en.c')).toEqual([...r.c]);
    expect(values('en.K')).toEqual([...r.kEnc]);
    expect(values('de.c')).toEqual([...r.cDec]);
    expect(values('de.K')).toEqual([...r.kDec]);
  });

  // The plain functions run without a recorder, so a difference caused by tracing would show up here.
  it('traced values equal the plain functions, incl. implicit rejection', () => {
    const seeds = [defaultInput(), ...keygenVec.tests.slice(1, 3).map((t, n) => ({
      ...defaultInput(), d: hexToBytes(t.d), z: hexToBytes(t.z), m: hexToBytes(encapDecapVec.encapsulation[n + 1].m),
    }))];
    for (const seed of seeds) {
      for (const tamper of [false, true]) {
        const input = { ...seed, tamper };
        const { steps } = runExchange(input);
        const values = (id: string) => steps.find((s) => s.id === id)!.values;
        const { ek, dk } = keygen(input.d, input.z);
        const { K, c } = encaps(ek, input.m);
        const cDec = c.map((b, i) => (tamper && i === 0 ? b ^ 1 : b));
        const kDec = decaps(dk, cDec);
        expect(values('kg.ek')).toEqual([...ek]);
        expect(values('kg.dk')).toEqual([...dk]);
        expect(values('en.c')).toEqual([...c]);
        expect(values('en.K')).toEqual([...K]);
        expect(values('de.c')).toEqual([...cDec]);
        expect(values('de.K')).toEqual([...kDec]);
        expect(bytesToHex(kDec) === bytesToHex(K)).toBe(!tamper);
      }
    }
  });

  it('default exchange agrees with itself and noble', () => {
    const r = runExchange(defaultInput());
    expect(bytesToHex(r.kDec)).toBe(bytesToHex(r.kEnc));
    expect(r.rejected).toBe(false);
    expect(r.mismatches).toEqual([]);
  });

  it('tamper triggers implicit rejection', () => {
    const input = { ...defaultInput(), tamper: true };
    const r = runExchange(input);
    expect(r.rejected).toBe(true);
    expect(r.cDec[0]).toBe(r.c[0] ^ 1);
    expect(bytesToHex(r.kDec)).not.toBe(bytesToHex(r.kEnc));
    expect([...r.kDec]).toEqual(r.steps.find((s) => s.id === 'de.Kbar')!.values);
    const j = createHash('shake256', { outputLength: 32 }).update(concatBytes(input.z, r.cDec)).digest('hex');
    expect(bytesToHex(r.kDec)).toBe(j);
    expect(r.mismatches).toEqual([]);
  });

  it('crossCheck detects a corrupted byte', () => {
    const r = runExchange(defaultInput());
    const flip = (x: Uint8Array, i: number) => x.map((b, j) => (j === i ? b ^ 1 : b));
    expect(crossCheck({ ...r, ek: flip(r.ek, 100) })).toEqual(['ek']);
    expect(crossCheck({ ...r, kDec: flip(r.kDec, 31) })).toEqual(['K(Decaps)']);
  });
});

describe('tls', () => {
  it('keyShare is group, length, ek and the X25519 public key', () => {
    const r = runExchange(defaultInput());
    expect(r.steps.filter((s) => s.section === 'tls').map((s) => s.id)).toEqual(['tls.xPriv', 'tls.xPub', 'tls.keyShare']);
    const ks = r.steps.find((s) => s.id === 'tls.keyShare')!.values;
    expect(ks).toHaveLength(1220);
    expect(ks.slice(0, 4)).toEqual([0x11, 0xec, 0x04, 0xc0]);
    expect(ks.slice(4, 1188)).toEqual([...r.ek]);
    expect(bytesToHex(Uint8Array.from(ks.slice(1188)))).toBe(X25519_PUB);
  });

  it('X25519 constant matches RFC 7748', () => {
    const key = Buffer.from('302e020100300506032b656e04220420' + X25519_PRIV, 'hex');
    const spki = createPublicKey(createPrivateKey({ key, format: 'der', type: 'pkcs8' })).export({ type: 'spki', format: 'der' });
    expect(spki.subarray(-32).toString('hex')).toBe(X25519_PUB);
  });
});

describe('parseSeed', () => {
  const LEN = 'd 必须是 64 个十六进制字符（32 字节）';
  const HEX = '只能包含 0-9、a-f';

  it('accepts trimmed uppercase hex', () => {
    const upper = parseSeed('d', `  ${DEFAULT.d.toUpperCase()}\n`);
    const lower = parseSeed('d', DEFAULT.d);
    expect(upper.ok && bytesToHex(upper.bytes)).toBe(DEFAULT.d);
    expect(lower.ok && bytesToHex(lower.bytes)).toBe(DEFAULT.d);
  });

  it('rejects empty input', () => {
    expect(parseSeed('d', '')).toEqual({ ok: false, error: 'd 不能为空' });
    expect(parseSeed('d', '   ')).toEqual({ ok: false, error: 'd 不能为空' });
  });

  it('rejects wrong length', () => {
    expect(parseSeed('d', DEFAULT.d.slice(1))).toEqual({ ok: false, error: LEN });
    expect(parseSeed('d', DEFAULT.d + 'ab')).toEqual({ ok: false, error: LEN });
  });

  it('rejects non-hex characters, 0x prefix and inner spaces', () => {
    expect(parseSeed('m', 'g' + DEFAULT.m.slice(1))).toEqual({ ok: false, error: `m ${HEX}` });
    expect(parseSeed('d', '0x' + DEFAULT.d.slice(2))).toEqual({ ok: false, error: `d ${HEX}` });
    expect(parseSeed('z', `${DEFAULT.z.slice(0, 32)} ${DEFAULT.z.slice(32)}`)).toEqual({ ok: false, error: `z ${HEX}` });
  });
});
