import { randomInt } from 'node:crypto';

export interface RandomSource {
  nextInt(maxExclusive: number): number;
}

export function createCryptoRng(): RandomSource {
  return {
    nextInt(maxExclusive: number) {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new Error('maxExclusive debe ser un entero mayor que cero.');
      }
      return randomInt(maxExclusive);
    },
  };
}

export function createSeededRng(seed: number): RandomSource {
  let state = seed >>> 0;

  return {
    nextInt(maxExclusive: number) {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new Error('maxExclusive debe ser un entero mayor que cero.');
      }

      state = (state + 0x6d2b79f5) | 0;
      let value = Math.imul(state ^ (state >>> 15), 1 | state);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      const random = ((value ^ (value >>> 14)) >>> 0) / 4294967296;

      return Math.floor(random * maxExclusive);
    },
  };
}
