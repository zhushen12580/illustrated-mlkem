// One continuous ML-KEM-768 exchange (KeyGen → Encaps → Decaps) recorded as Steps for the page.
import { hexToBytes } from '@noble/hashes/utils.js';
import { keygen } from './mlkem';
import type { Step } from './trace';

// d, z: ACVP ML-KEM-keyGen-FIPS203 tcId 26; m: ACVP ML-KEM-encapDecap-FIPS203 encapsulation tcId 26.
export const DEFAULT = {
  keygenTcId: 26,
  mTcId: 26,
  d: '662f991d44c84d2580dd89393968ec2ddd33b905195c3596ec5293cd714f78cb',
  z: 'c843f5583d31b7593c28859da3a127764d124352b6a7cc5b87d74ffc22894e05',
  m: 'e6fdbf2bfa64beeac0fc8b546bdf79004a222e0aa372258f1f403246603258de',
};

export type ExchangeInput = { d: Uint8Array; z: Uint8Array; m: Uint8Array; tamper: boolean };
export type ExchangeResult = { input: ExchangeInput; steps: Step[]; ek: Uint8Array; dk: Uint8Array };

export const defaultInput = (): ExchangeInput => ({
  d: hexToBytes(DEFAULT.d), z: hexToBytes(DEFAULT.z), m: hexToBytes(DEFAULT.m), tamper: false,
});

export function runExchange(input: ExchangeInput): ExchangeResult {
  const steps: Step[] = [];
  const { ek, dk } = keygen(input.d, input.z, (s) => steps.push(s));
  return { input, steps, ek, dk };
}
