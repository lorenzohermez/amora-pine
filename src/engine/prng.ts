/**
 * Générateur pseudo-aléatoire identique à `random.Random(chaîne)` de Python.
 *
 * Pourquoi : une seed doit donner la même mine dans la version Python et dans la version
 * web. Python initialise un Mersenne Twister (MT19937) avec le texte de la seed suivi de
 * son empreinte SHA-512 ; `random()` assemble ensuite deux tirages de 32 bits en un
 * flottant de 53 bits. Tout est reproduit ici, sans dépendance, et vérifié par les tests
 * contre des valeurs produites par Python.
 */

// ------------------------------------------------------------------ SHA-512

const MASK64 = (1n << 64n) - 1n;

/** Racine k-ième entière par défaut (méthode de Newton). */
function integerRoot(n: bigint, k: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / Number(k)));
  for (;;) {
    const next = ((k - 1n) * x + n / x ** (k - 1n)) / k;
    if (next >= x) return x;
    x = next;
  }
}

function firstPrimes(count: number): number[] {
  const primes: number[] = [];
  for (let candidate = 2; primes.length < count; candidate += 1) {
    if (primes.every((p) => candidate % p !== 0)) primes.push(candidate);
  }
  return primes;
}

// Les constantes de SHA-512 sont les 64 premiers bits de la partie fractionnaire des racines
// carrées (état initial) et cubiques (tours) des premiers nombres premiers : on les calcule
// plutôt que de les recopier.
const INITIAL_HASH: bigint[] = firstPrimes(8).map(
  (p) => integerRoot(BigInt(p) << 128n, 2n) & MASK64,
);
const ROUND_CONSTANTS: bigint[] = firstPrimes(80).map(
  (p) => integerRoot(BigInt(p) << 192n, 3n) & MASK64,
);

const rotateRight = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & MASK64;

/** Empreinte SHA-512 (64 octets) d'une suite d'octets. */
export function sha512(message: Uint8Array): Uint8Array {
  const length = message.length;
  const padded = new Uint8Array(Math.ceil((length + 17) / 128) * 128);
  padded.set(message);
  padded[length] = 0x80;
  new DataView(padded.buffer).setBigUint64(padded.length - 8, BigInt(length) * 8n);

  const state = [...INITIAL_HASH];
  const words = new Array<bigint>(80);
  const view = new DataView(padded.buffer);
  for (let offset = 0; offset < padded.length; offset += 128) {
    for (let i = 0; i < 16; i += 1) words[i] = view.getBigUint64(offset + i * 8);
    for (let i = 16; i < 80; i += 1) {
      const w15 = words[i - 15]!;
      const w2 = words[i - 2]!;
      const s0 = rotateRight(w15, 1n) ^ rotateRight(w15, 8n) ^ (w15 >> 7n);
      const s1 = rotateRight(w2, 19n) ^ rotateRight(w2, 61n) ^ (w2 >> 6n);
      words[i] = (words[i - 16]! + s0 + words[i - 7]! + s1) & MASK64;
    }
    let [a, b, c, d, e, f, g, h] = state as [
      bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint,
    ];
    for (let i = 0; i < 80; i += 1) {
      const sum1 = rotateRight(e, 14n) ^ rotateRight(e, 18n) ^ rotateRight(e, 41n);
      const choose = (e & f) ^ (~e & MASK64 & g);
      const temp1 = (h + sum1 + choose + ROUND_CONSTANTS[i]! + words[i]!) & MASK64;
      const sum0 = rotateRight(a, 28n) ^ rotateRight(a, 34n) ^ rotateRight(a, 39n);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) & MASK64;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) & MASK64;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & MASK64;
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => {
      state[i] = (state[i]! + value) & MASK64;
    });
  }

  const digest = new Uint8Array(64);
  const out = new DataView(digest.buffer);
  state.forEach((value, i) => out.setBigUint64(i * 8, value));
  return digest;
}

// ------------------------------------------------------------------ Mersenne Twister

const N = 624;
const M = 397;

/** Équivalent de `random.Random(seed)` de Python pour une graine de type `str`. */
export class PythonRandom {
  readonly #mt = new Uint32Array(N);
  #index = N;

  constructor(seed: string) {
    const text = new TextEncoder().encode(seed);
    const digest = sha512(text);
    const bytes = new Uint8Array(text.length + digest.length);
    bytes.set(text);
    bytes.set(digest, text.length);
    this.#initByArray(PythonRandom.#keyFromBytes(bytes));
  }

  /** Entier Python (octets en gros-boutiste) découpé en mots de 32 bits, poids faible d'abord. */
  static #keyFromBytes(bytes: Uint8Array): number[] {
    let first = 0;
    while (first < bytes.length - 1 && bytes[first] === 0) first += 1;
    const significant = bytes.subarray(first);
    const words = Math.ceil(significant.length / 4);
    const key: number[] = [];
    for (let i = 0; i < words; i += 1) {
      let word = 0;
      for (let b = 0; b < 4; b += 1) {
        const position = significant.length - 1 - (i * 4 + b);
        if (position >= 0) word += significant[position]! * 2 ** (8 * b);
      }
      key.push(word >>> 0);
    }
    return key;
  }

  #initGenrand(seed: number): void {
    const mt = this.#mt;
    mt[0] = seed >>> 0;
    for (let i = 1; i < N; i += 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = (Math.imul(1812433253, previous) + i) >>> 0;
    }
  }

  #initByArray(key: number[]): void {
    const mt = this.#mt;
    this.#initGenrand(19650218);
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k -= 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = ((mt[i]! ^ Math.imul(previous, 1664525)) + key[j]! + j) >>> 0;
      i += 1;
      j += 1;
      if (i >= N) {
        mt[0] = mt[N - 1]!;
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k -= 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = ((mt[i]! ^ Math.imul(previous, 1566083941)) - i) >>> 0;
      i += 1;
      if (i >= N) {
        mt[0] = mt[N - 1]!;
        i = 1;
      }
    }
    mt[0] = 0x80000000;
    this.#index = N;
  }

  #regenerate(): void {
    const mt = this.#mt;
    const mix = (upper: number, lower: number): number => {
      const y = (upper & 0x80000000) | (lower & 0x7fffffff);
      return (y >>> 1) ^ (lower & 1 ? 0x9908b0df : 0);
    };
    let k = 0;
    for (; k < N - M; k += 1) mt[k] = (mt[k + M]! ^ mix(mt[k]!, mt[k + 1]!)) >>> 0;
    for (; k < N - 1; k += 1) mt[k] = (mt[k + M - N]! ^ mix(mt[k]!, mt[k + 1]!)) >>> 0;
    mt[N - 1] = (mt[M - 1]! ^ mix(mt[N - 1]!, mt[0]!)) >>> 0;
    this.#index = 0;
  }

  /** Prochain entier de 32 bits non signé. */
  nextUint32(): number {
    if (this.#index >= N) this.#regenerate();
    let y = this.#mt[this.#index]!;
    this.#index += 1;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** Flottant dans [0, 1) sur 53 bits, comme `random.random()`. */
  random(): number {
    const high = this.nextUint32() >>> 5;
    const low = this.nextUint32() >>> 6;
    return (high * 67108864 + low) / 9007199254740992;
  }
}
