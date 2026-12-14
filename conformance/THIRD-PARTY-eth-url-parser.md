# Third-party conformance run: `eth-url-parser@1.0.4`

Measured, not asserted. Every number below was produced by executing the package,
not by reading its README.

- **Subject:** `eth-url-parser@1.0.4` (tarball `https://registry.npmjs.org/eth-url-parser/-/eth-url-parser-1.0.4.tgz`, 75772 bytes)
- **Harness:** `conformance/vectors.json` — 49 normative EIP-681 vectors
- **Run by:** `tools/run-eth-url-parser.mjs`
- **Raw output:** `conformance/eth-url-parser-report.json`

## Headline

```
AGREE    26 / 49   (53.1%)
DISAGREE 23
```

| verdict | count | meaning |
|---|---|---|
| `agree-fields` | 19 | both accept, all pinned fields match |
| `PARSER-ACCEPTS-INVALID` | 19 | parser accepts a string EIP-681 says is malformed |
| `agree-reject` | 7 | both reject |
| `PARSER-REJECTS-VALID` | 2 | parser rejects a well-formed URI |
| `FIELD-DIFF` | 2 | both accept, a pinned field differs |

## The serious one: silent truncation of over-length addresses

This is the finding that matters, and it is verified by direct input/output pairs:

```
input hex len 41  -> accepted -> 0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359
input hex len 42  -> accepted -> 0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359
input hex len 48  -> accepted -> 0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359
input hex len 36  -> REJECTED: Couldn not parse the url
```

A 41-character address is not the 40-character address with a trailing zero. The
parser silently discards the trailing hex characters and returns a **different,
well-formed address** that the user never typed. A caller then does:

```js
const { target_address } = parse(uri);
await signer.sendTransaction({ to: target_address, ... });
```

and pays a stranger. There is no error to catch and nothing in the output to
suggest anything went wrong — the returned value is a valid checksummed-length
address.

Truncation is worse than rejection here. A rejection is a bug the user sees and
works around. Truncation is a bug that spends money.

## Bad accepts, grouped by root cause

| cause | count | vector ids |
|---|---|---|
| over-length address silently truncated | 6 | C-03, C-04, C-05, C-06, T-08, X-05 |
| malformed `?value=` accepted (incl. empty, `1.5`, `@0`, `@`) | 7 | C-07, A-03, A-07, A-08, A-09, A-10, T-06 |
| nonexistent / malformed function selector accepted | 5 | T-03, T-05, T-07, T-09, X-04 |
| zero address accepted as a transfer target | 1 | C-12 |

`0x0000000000000000000000000000000000000000` is accepted with
`isTokenTransfer: false`. Burning funds to the zero address is unrecoverable.

## False accepts, not listed above

`S-06` (`Ethereum:` with a capital E) and `X-03` (a URI with leading and trailing
whitespace) are **rejected** by the parser. BIP-173/EIP-681 are lenient about the
scheme prefix in practice; I flag these as `PARSER-REJECTS-VALID` but they are the
least important disagreements and trivially arguable.

## Corrections to this document's own history

My first run of this harness reported **17 phantom `FIELD-DIFF`s** and a 22.4%
agreement rate. That was my bug, not the parser's: I probed camelCase field names
(`targetAddress`, `address`, `to`) while the parser returns snake_case
(`target_address`, `chain_id`, `function_name`, `parameters.{value,address,uint256}`).
The tell was `target undefined` on *every* accept case — the field existed and I
read the wrong key. Fixed by probing the real output shape first, then re-running.

Both numbers are kept here because a report that quietly deletes its wrong first
draft is not trustworthy.

## Reproducing

```
node tools/fetch-pkg.mjs eth-url-parser        # tarball, no npm needed
tar -xzf _pkg.tgz -C node_modules/eth-url-parser --strip-components=1
node tools/run-eth-url-parser.mjs
node tools/verify-truncation.mjs               # the truncation pairs alone
```
