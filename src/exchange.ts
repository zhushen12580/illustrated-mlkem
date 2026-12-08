// One continuous ML-KEM-768 exchange (KeyGen → Encaps → Decaps) recorded as Steps for the page.
import { bytesToHex, concatBytes, hexToBytes } from '@noble/hashes/utils.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { decaps, encaps, keygen } from './mlkem';
import { type Step, concat, range } from './trace';

// d, z: ACVP ML-KEM-keyGen-FIPS203 tcId 26; m: ACVP ML-KEM-encapDecap-FIPS203 encapsulation tcId 26.
export const DEFAULT = {
  keygenTcId: 26,
  mTcId: 26,
  d: '662f991d44c84d2580dd89393968ec2ddd33b905195c3596ec5293cd714f78cb',
  z: 'c843f5583d31b7593c28859da3a127764d124352b6a7cc5b87d74ffc22894e05',
  m: 'e6fdbf2bfa64beeac0fc8b546bdf79004a222e0aa372258f1f403246603258de',
};

// RFC 7748 §6.1 Alice's X25519 key pair; the TLS section only shows byte layout, so no X25519 is computed.
export const X25519_PRIV = '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a';
export const X25519_PUB = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a';

// KeyShareEntry header: group 0x11EC (X25519MLKEM768), length 0x04C0 = 1216 = ek 1184 + X25519 32.
const KEY_SHARE_HEAD = [0x11, 0xec, 0x04, 0xc0];

export function tlsSteps(ek: Uint8Array): Step[] {
  const pub = [...hexToBytes(X25519_PUB)];
  const base = { section: 'tls', kind: 'bytes' } as const;
  const allPriv = [{ step: 'tls.xPriv', indices: range(0, 32) }];
  return [
    { ...base, id: 'tls.xPriv', label: 'a', op: 'RFC 7748 §6.1 Alice 的私钥（常量）', title: 'a：RFC 7748 §6.1 Alice 的私钥（常量）',
      fips: 'RFC 7748 §6.1', values: [...hexToBytes(X25519_PRIV)], sources: () => [] },
    { ...base, id: 'tls.xPub', label: 'X25519 公钥', op: 'X25519(a, 9)', title: 'X25519 公钥 = X25519(a, 9)',
      fips: 'RFC 7748 §6.1', values: pub, sources: () => allPriv },
    { ...base, id: 'tls.keyShare', label: 'KeyShareEntry', op: '0x11EC ‖ 0x04C0 ‖ ek ‖ X25519 公钥',
      title: 'KeyShareEntry = 0x11EC ‖ 0x04C0 ‖ ek ‖ X25519 公钥', fips: 'draft-ietf-tls-ecdhe-mlkem',
      values: [...KEY_SHARE_HEAD, ...ek, ...pub], parts: [2, 2, 1184, 32],
      sources: concat([{ step: null, len: 4 }, { step: 'kg.ek', len: 1184 }, { step: 'tls.xPub', len: 32 }]) },
  ];
}

export type ExchangeInput = { d: Uint8Array; z: Uint8Array; m: Uint8Array; tamper: boolean };
export type ExchangeResult = {
  input: ExchangeInput; steps: Step[]; ek: Uint8Array; dk: Uint8Array;
  c: Uint8Array; cDec: Uint8Array; kEnc: Uint8Array; kDec: Uint8Array; rejected: boolean; mismatches: string[];
};

export const defaultInput = (): ExchangeInput => ({
  d: hexToBytes(DEFAULT.d), z: hexToBytes(DEFAULT.z), m: hexToBytes(DEFAULT.m), tamper: false,
});

// Only surrounding whitespace is trimmed, so "0x…" or inner spaces are reported as non-hex.
export function parseSeed(name: string, text: string): { ok: true; bytes: Uint8Array } | { ok: false; error: string } {
  const hex = text.trim();
  if (!hex) return { ok: false, error: `${name} 不能为空` };
  if (!/^[0-9a-f]*$/i.test(hex)) return { ok: false, error: `${name} 只能包含 0-9、a-f` };
  if (hex.length !== 64) return { ok: false, error: `${name} 必须是 64 个十六进制字符（32 字节）` };
  return { ok: true, bytes: hexToBytes(hex.toLowerCase()) };
}

// tamper flips bit 0 of c[0] before Decaps.
export function runExchange(input: ExchangeInput): ExchangeResult {
  const steps: Step[] = [];
  const rec = (s: Step) => steps.push(s);
  const { ek, dk } = keygen(input.d, input.z, rec);
  const { K: kEnc, c } = encaps(ek, input.m, rec);
  const cDec = c.slice();
  if (input.tamper) cDec[0] ^= 1;
  const kDec = decaps(dk, cDec, rec);
  steps.push(...tlsSteps(ek));
  const cPrime = steps.find((s) => s.id === 'de.cPrime')!.values;
  const rejected = cPrime.some((b, i) => b !== cDec[i]);
  const r = { input, steps, ek, dk, c, cDec, kEnc, kDec, rejected };
  return { ...r, mismatches: crossCheck(r) };
}

// Re-runs the same exchange with @noble/post-quantum; returns the names of values that differ.
export function crossCheck(r: Omit<ExchangeResult, 'mismatches'>): string[] {
  const { d, z, m, tamper } = r.input;
  const { publicKey, secretKey } = ml_kem768.keygen(concatBytes(d, z));
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(publicKey, m);
  const cDec = cipherText.slice();
  if (tamper) cDec[0] ^= 1;
  const pairs: [string, Uint8Array, Uint8Array][] = [
    ['ek', r.ek, publicKey], ['dk', r.dk, secretKey], ['c', r.c, cipherText],
    ['K(Encaps)', r.kEnc, sharedSecret], ['K(Decaps)', r.kDec, ml_kem768.decapsulate(cDec, secretKey)],
  ];
  return pairs.filter(([, ours, noble]) => bytesToHex(ours) !== bytesToHex(noble)).map(([name]) => name);
}
