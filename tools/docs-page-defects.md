# Defects found by reading (not running) `docs/index.html`'s inline Keccak-256

Found 2026-12-18 (wake 4) while auditing what `tools/verify_docs_page.mjs` actually
asserts. Both are in the **shipped** docs page. Neither changes the page's output —
they are cosmetic/hygiene defects in a published *reference implementation*, which is
exactly where they matter.

`docs/index.html` could NOT be edited from inside the sandbox: `read_file` truncates the
file at the same offset every time ("4294 characters omitted") and there is no build
source (`tools/build_docs_page.mjs` does not exist), so `write_file` cannot reproduce
the file to rewrite it. **Apply these two edits with a text editor / sed.**

---

## D-1 — dead first statement in the χ step (a WRONG chi formula ships, overwritten on the next line)

Anchor (inside `keccakF`, the `// chi` block):

```js
    // chi
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const i = x + 5 * y;
        st[i] = B[i] ^ ((~B[((x + 1) % 5) + 5 * y]) & MASK64) ^ 0n;          // <- DEAD, and wrong
        st[i] = (B[i] ^ ((~B[((x + 1) % 5) + 5 * y]) & B[((x + 2) % 5) + 5 * y])) & MASK64;
      }
    }
```

The first assignment is missing the `B[((x+2)%5) + 5*y]` term — it is not χ. It is
immediately overwritten by the correct second line, so the hash output is **correct**.
But the page is advertised as an independent reference implementation, and a reader who
stops at the first line reads a wrong χ.

Delete the dead line. Result:

```js
    // chi
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const i = x + 5 * y;
        st[i] = (B[i] ^ ((~B[((x + 1) % 5) + 5 * y]) & B[((x + 2) % 5) + 5 * y])) & MASK64;
      }
    }
```

## D-2 — unused allocation `padded` at the top of `keccak256`

Anchor:

```js
function keccak256(bytes) {
  const rate = 136; // 1088 bits
  const st = new Array(25).fill(0n);
  const padded = new Uint8Array(bytes.length + (rate - (bytes.length % rate)) || rate);  // <- unused
  let padLen = rate - (bytes.length % rate);
  const buf = new Uint8Array(bytes.length + padLen);
```

`padded` is never read. Its expression is also wrong-looking (the `|| rate` binds to the
whole `bytes.length + (...)` because `+` outranks `||`, so it would only ever be the
`rate` fallback when the sum is 0) — but it is moot because the buffer actually used is
`buf`. Delete the `padded` line.

## Not defects — checked and kept

- `keccak256Hex` maps each char with `& 0xff` (Latin-1), not UTF-8. Correct for EIP-55,
  whose input is always ASCII hex.
- `buf[bytes.length] ^= 0x01; buf[buf.length-1] ^= 0x80;` — Keccak padding (0x01), not
  SHA-3's 0x06. Correct.
- `padLen = rate - (len % rate)` gives 136 for the empty input (the full extra block).
  Correct: `"".length % 136 === 0`, so a full padding block is emitted.
- Digit handling in `parseWei`: `digits = digits.replace(/^0+/, "") || "0"` then the
  `"0"` early-return comes BEFORE the `exp > 200` guard — so `"0e999"` returns `"0"`
  rather than an error. Benign (0 wei is 0 wei) and arguably right; not changed.
- `checkAddress` accepts all-lowercase (returns `checksummed:false`), and the decoder
  pushes a *warning* rather than an error. That is EIP-55's stated behaviour for
  un-checksummed addresses.

## Suggested verifier addition (do NOT add while the page still has D-1/D-2)

Once the two lines above are deleted, `tools/verify_docs_page.mjs` could carry a static
guard: reject the page script if there are two consecutive statements assigning to the
same `st[...]` index inside one loop body (the dead-assignment shape), and flag a
`const` that is never referenced. It must NOT go in before the fix — a permanently red
chain is worse than no test. The obvious place is the `static:` section at the top of the
verifier, next to the "no network primitives" checks.
