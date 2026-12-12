# Illustrated ML-KEM

Every byte of a real post-quantum key exchange, computed in your browser and clickable back to where it came from.

English | [简体中文](README.zh-CN.md)

**Hosted demo: not online yet.** Once this repository is public and GitHub Pages is enabled (see [Deployment](#deployment)), the page will be served at `https://zhushen12580.github.io/illustrated-mlkem/`. Until then, run it locally from a source checkout, as described in [Quick start](#quick-start).

![Clicking byte ek[1] highlights the two t̂ coefficients it encodes, and the side panel lists its provenance level by level back to the seed d](docs/images/demo.png)

*Click ek[1]: the two t̂ coefficients it packs light up, and the panel walks the chain back to the seed d.*

The page runs a complete ML-KEM-768 (FIPS 203) key exchange — KeyGen → Encaps → Decaps — using the real parameters, seeded with an official NIST test vector. All of its roughly 21,000 bytes and polynomial coefficients are on the page, and each one can be traced to its sources. A final section shows how the 1216-byte X25519MLKEM768 `key_share` in a TLS 1.3 ClientHello is assembled.

> The page text is in Chinese. The maths, the hex and the FIPS 203 line references read the same in any language.

## Features

- **Real parameters, official vectors.** The default ek (1184 bytes) and dk (2400 bytes) match NIST ACVP keyGen tcId 26 byte for byte. c is 1088 bytes, K is 32.
- **Click-to-trace provenance.** Select any byte or coefficient: direct sources get a solid fill, indirect sources a light fill, and the panel lists the chain level by level with jump links. Concatenations, slices, ByteEncode/ByteDecode (down to the bit), Compress/Decompress and NTT-domain products map to exact indices. Hashes, XOFs and sampling point to their whole input, and NTT to the whole polynomial, because those operations mix everything.
- **Live cross-check.** Every exchange is recomputed with [@noble/post-quantum](https://github.com/paulmillr/noble-post-quantum), and a badge shows whether both implementations agree on ek, dk, c and K.
- **Your own seeds.** Edit d, z and m, or draw random ones. Invalid hex gets an inline error and keeps the current result.
- **Implicit rejection.** A switch flips the lowest bit of c[0] before Decaps, so you can watch Decaps return the pseudorandom key K̄ = J(z‖c) instead of an error.
- **X25519MLKEM768 in TLS.** The 1220-byte KeyShareEntry is `11 ec 04 c0` ‖ ek ‖ an X25519 public key (Alice's key from RFC 7748 §6.1). Click its bytes to trace them back to ek.
- **Keyboard and phone.** Tab to a grid, move with the arrow keys, Enter to select, Esc to clear. On narrow screens the panel docks at the bottom.
- **Copy as hex** on every byte card.
- **Static site.** No backend, no network requests, no storage. Everything is computed in the page.

## Quick start

Requires Node.js 22 and npm 10. No API keys, accounts or environment variables.

In the root of a source checkout of this repository (the folder that contains `package.json`), run:

```powershell
npm ci
npm run dev
```

Open http://localhost:5173/illustrated-mlkem/.

The GitHub repository is not public yet, so cloning it asks for credentials. It goes public together with the hosted demo; from then on you can get a checkout with `git clone https://github.com/zhushen12580/illustrated-mlkem.git`.

## Usage

Production build and local preview:

```powershell
npm run build
npm run preview
```

Open http://localhost:4173/illustrated-mlkem/.

On the page:

- **Click any cell** (a byte or a coefficient). The side panel lists the provenance chain level by level: each step with the steps it was computed from (for example σ ← d, then s ← σ), plus 「跳到」 (jump to) links. Press Esc to clear.
- **Change the seeds**: edit d, z or m (64 hex characters each) and click 「重算」 (recompute), click 「换个随机种子」 for random seeds, or 「恢复 NIST 向量」 to go back to the NIST vector.
- **Tamper toggle**: tick 「篡改密文（翻转 c[0] 最低位）」 to flip the lowest bit of c[0] before Decaps.
- Each byte card has a 「复制」 (copy) button that copies its value as lowercase hex.

![The top of the page: the agreement badge, the d, z and m seed inputs and the start of KeyGen](docs/images/overview.png)

![With the tamper switch on, Decaps shows c′ ≠ c and returns K̄ = J(z‖c); below it the TLS section begins](docs/images/implicit-rejection.png)

![The KeyShareEntry: 11 ec 04 c0, then ek, then the X25519 public key; byte 4 is traced back to ek[0]](docs/images/tls-key-share.png)

## How it works

- `src/mlkem.ts` is our own ML-KEM-768: NTT, sampling, compression, encoding, K-PKE, KeyGen, Encaps, Decaps. Each FIPS 203 step can record a `Step`: its values, the algorithm line it comes from, and a `sources(i)` function that names the cells value `i` was computed from.
- `src/trace.ts` walks those functions breadth-first to find every direct and indirect source of a cell, then orders the traced steps into levels so that each step sits below everything it feeds.
- `src/exchange.ts` chains KeyGen, Encaps, Decaps and the TLS key share into one exchange and compares the result with @noble/post-quantum.
- `src/view.ts` renders every value as a plain DOM cell and handles clicks and keys with event delegation. There is no UI framework.

A recompute plus render takes well under a second in Chromium.

## Tests

Unit tests run offline against the vector files committed in `test/vectors/`:

```powershell
npm test
```

End-to-end page tests (Playwright, Chromium only). They build the site and start their own preview server on port 4173, so stop any server already using that port:

```powershell
npx playwright install chromium
npm run test:e2e
```

What the tests check:

- **NIST ACVP vectors**: `test/vectors/` holds the ML-KEM-768 cases from [usnistgov/ACVP-Server](https://github.com/usnistgov/ACVP-Server/tree/c719d09ba78c58c8a2083f0967c23fafb2e088bc/gen-val/json-files) at commit `c719d09ba78c58c8a2083f0967c23fafb2e088bc` (`ML-KEM-keyGen-FIPS203`, `ML-KEM-encapDecap-FIPS203`). The tests run all of them: 25 keyGen, 25 encapsulation and 10 decapsulation cases, five of which use a modified ciphertext and exercise implicit rejection.
- **Cross-check with @noble/post-quantum**: 100 deterministic seed sets (derived from SHAKE256) must give the same ek, dk, c and K as noble, including Decaps of a tampered ciphertext.
- **Trace consistency**: the final value of every instrumented step equals what the plain functions return, and the provenance mappings are unit-tested (for example ek[1] ← t̂[0] coefficients 0 and 1).
- **In the browser**: the default example uses the d and z of ACVP keyGen tcId 26, so its ek and dk match the official answer. Its Encaps/Decaps pair is chained onto that ek and has no ACVP answer, so the badge checks it live against noble.

## Disclaimer

This is an educational implementation. It is not constant-time and has no side-channel protection. Do not use it in production.

## Deployment

`npm run build` writes only static files to `dist/`, built with base path `/illustrated-mlkem/`.

`.github/workflows/pages.yml` deploys the site on every push to `main`: it runs `npm ci` and `npm run build`, uploads `dist/` and publishes it to GitHub Pages. The jobs are skipped while the repository is private. Enable Pages once under **Settings → Pages → Source: GitHub Actions**.

## License

[MIT](LICENSE)

Built with Claude Code & Codex
