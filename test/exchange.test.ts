import { describe, expect, it } from 'vitest';
import { bytesToHex } from '@noble/hashes/utils.js';
import keygenVec from './vectors/acvp-mlkem768-keygen.json';
import encapDecapVec from './vectors/acvp-mlkem768-encapdecap.json';
import { DEFAULT, defaultInput, runExchange } from '../src/exchange';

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
});
