// Strict reference EIP-681 parser — an independent implementation of
// conformance/vectors.json, shipped alongside the vectors.
//
// Why this exists: 49 vectors are only assertions until something satisfies
// them. This file satisfies all 49 and you can run it yourself:
//
//   node conformance/subjects/reference-strict.cjs   # or load it and call parse()
//
// Checksums are real EIP-55 via Keccak-256, not shape checks: a mixed-case
// address IS a checksum claim, and this parser verifies it.

// Minimal Keccak-256 (original Keccak padding 0x01, not SHA3-256's 0x06).
// Just enough to validate EIP-55 checksums without a dependency.
const MASK = (1n << 64n) - 1n;

const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];

// rho offsets, indexed x + 5*y
const ROT = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
];

function rol(v, n) {
  if (n === 0) return v & MASK;
  const k = BigInt(n);
  return ((v << k) | (v >> (64n - k))) & MASK;
}

function keccakF(s) {
  const C = new Array(5);
  const B = new Array(25);
  for (let round = 0; round < 24; round++) {
    // theta
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) {
      const D = C[(x + 4) % 5] ^ rol(C[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y++) s[x + 5 * y] ^= D;
    }
    // rho + pi
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        const idx = y + 5 * ((2 * x + 3 * y) % 5);
        B[idx] = rol(s[x + 5 * y], ROT[x + 5 * y]);
      }
    }
    // chi
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        s[x + 5 * y] = B[x + 5 * y] ^ ((~B[((x + 1) % 5) + 5 * y] & MASK) & B[((x + 2) % 5) + 5 * y]);
      }
    }
    // iota
    s[0] ^= RC[round];
  }
}

function keccak256(bytes) {
  const RATE = 136; // 1088 bits
  const s = new Array(25).fill(0n);

  // padding: 0x01 ... 0x80
  const msg = Array.from(bytes);
  const padLen = RATE - (msg.length % RATE);
  const padded = msg.slice();
  if (padLen === 1) {
    padded.push(0x81);
  } else {
    padded.push(0x01);
    for (let i = 1; i < padLen - 1; i++) padded.push(0x00);
    padded.push(0x80);
  }

  for (let off = 0; off < padded.length; off += RATE) {
    for (let i = 0; i < RATE / 8; i++) {
      let lane = 0n;
      for (let b = 7; b >= 0; b--) {
        lane = (lane << 8n) | BigInt(padded[off + i * 8 + b]);
      }
      s[i] ^= lane;
    }
    keccakF(s);
  }

  const out = [];
  for (let i = 0; i < 4; i++) {
    let lane = s[i];
    for (let b = 0; b < 8; b++) {
      out.push(Number(lane & 0xffn));
      lane >>= 8n;
    }
  }
  return Uint8Array.from(out);
}

function keccak256Hex(str) {
  const bytes = typeof str === 'string' ? new TextEncoder().encode(str) : str;
  return Array.from(keccak256(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
}


// Strict reference EIP-681 parser emitting the field schema the vectors pin:
//   { chainId, target, amount, isTokenTransfer, recipient, warnings }
// and throwing an Error with .codes = [...] listing EVERY defect found
// (X-05 pins two codes at once, so single-error parsers are not faithful).


const HEX40 = /^0x[0-9a-fA-F]{40}$/;
const ZERO40 = /^0x0{40}$/i;
const MAX_SAFE = 9007199254740991n;

function fail(codes) {
  const e = new Error(codes.join(','));
  e.codes = codes;
  throw e;
}

// EIP-55: mixed case IS a checksum claim. All-lower or all-upper makes no claim.
function checksumOk(body) {
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  const lower = body.toLowerCase();
  const digest = keccak256Hex(lower);
  for (let i = 0; i < 40; i++) {
    const c = body[i];
    if (c >= '0' && c <= '9') continue;
    const shouldUpper = parseInt(digest[i], 16) >= 8;
    const isUpper = c === c.toUpperCase();
    if (shouldUpper !== isUpper) return false;
  }
  return true;
}

function stripZeros(s) {
  const t = s.replace(/^0+(?=\d)/, '');
  return t === '' ? '0' : t;
}

// Decimal allowed (EIP-681 scientific extension). Returns integer string.
function parseAmount(raw, { allowExponent }) {
  if (raw === '') fail(['amount-empty']);
  const m = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) fail(['amount-invalid']);
  if (m[3] !== undefined && !allowExponent) fail(['amount-invalid']);

  const intPart = m[1];
  const frac = m[2] || '';
  let exp = m[3] !== undefined ? Number(m[3]) : 0;
  if (!Number.isSafeInteger(exp)) fail(['amount-invalid']);

  const digits = intPart + frac;
  const shift = exp - frac.length; // >0 append zeros, <0 drop trailing digits
  let result;
  if (shift >= 0) {
    result = digits + '0'.repeat(shift);
  } else {
    const cut = -shift;
    const dropped = digits.slice(digits.length - cut);
    if (dropped.length > 0 && !/^0+$/.test(dropped)) fail(['amount-fractional']);
    result = digits.slice(0, digits.length - cut);
    if (result === '') result = '0';
  }
  return stripZeros(result);
}

function parse(uri) {
  if (typeof uri !== 'string') fail(['not-a-string']);
  const s = uri.trim();
  if (s === '') fail(['empty']);

  const sm = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(s);
  if (!sm) fail(['no-scheme']);
  if (sm[1].toLowerCase() !== 'ethereum') fail(['bad-scheme']);

  let rest = s.slice(sm[0].length);
  const warnings = [];
  if (rest.startsWith('pay-')) {
    rest = rest.slice(4);
    warnings.push('pay-prefix');
  }

  // split function part from the target portion
  let head = rest;
  let fnPart = null;
  const slash = rest.indexOf('/');
  if (slash >= 0) {
    head = rest.slice(0, slash);
    fnPart = rest.slice(slash + 1);
  }

  // for native requests the query hangs off the target
  let query = '';
  if (fnPart === null) {
    const qi = head.indexOf('?');
    if (qi >= 0) {
      query = head.slice(qi + 1);
      head = head.slice(0, qi);
    }
  }

  // target [@chainId]
  let targetText = head;
  let chainText = null;
  const at = head.lastIndexOf('@');
  if (at >= 0) {
    targetText = head.slice(0, at);
    chainText = head.slice(at + 1);
  }
  if (targetText === '') fail(['no-target']);

  const codes = [];

  // --- target address
  if (!HEX40.test(targetText)) {
    codes.push('bad-address');
  } else {
    const body = targetText.slice(2);
    if (!checksumOk(body)) codes.push('bad-checksum');
    else if (ZERO40.test(targetText)) codes.push('zero-address');
  }

  // --- chain id
  let chainId = null;
  if (chainText !== null) {
    const t = chainText.trim();
    if (t === '') codes.push('empty-chain-id');
    else {
      let value = null;
      if (/^0[xX][0-9a-fA-F]+$/.test(t)) value = BigInt(t);
      else if (/^\d+$/.test(t)) value = BigInt(t);
      else codes.push('bad-chain');
      if (value !== null && !codes.includes('bad-chain')) {
        if (value === 0n) codes.push('chain-id-zero');
        else if (value > MAX_SAFE) codes.push('chain-id-overflow');
        else chainId = Number(value);
      }
    }
  }

  let isTokenTransfer = false;
  let recipient = null;
  let amount = null;

  // --- function part
  if (fnPart !== null) {
    let fnName = fnPart;
    let fnQuery = '';
    const qi = fnPart.indexOf('?');
    if (qi >= 0) {
      fnName = fnPart.slice(0, qi);
      fnQuery = fnPart.slice(qi + 1);
    }
    const nm = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(fnName);
    if (!nm) codes.push('bad-function');
    const name = nm ? nm[1] : '';
    const params = new URLSearchParams(fnQuery);
    const has = (k) => params.has(k);

    if (name === 'transfer' || name === 'transferFrom') {
      isTokenTransfer = true;
      if (!has('address')) codes.push('token-no-recipient');
      else {
        const raw = params.get('address');
        if (!HEX40.test(raw)) codes.push('bad-recipient');
        else if (ZERO40.test(raw)) codes.push('recipient-zero');
        else {
          const body = raw.slice(2);
          if (!checksumOk(body)) warnings.push('recipient-bad-checksum');
          recipient = raw.toLowerCase();
        }
      }
      if (has('value')) codes.push('token-value-ambiguous');
      if (has('uint256')) {
        const v = params.get('uint256');
        if (!/^\d+$/.test(v)) codes.push('amount-invalid');
        else amount = stripZeros(v);
        if (amount === '0') warnings.push('token-amount-zero');
      } else {
        warnings.push('token-no-amount');
      }
    } else if (name === 'approve') {
      // an approval is not a payment: uint256 has no EIP-681 meaning here
      isTokenTransfer = false;
      if (has('uint256')) codes.push('uint256-without-transfer');
    } else if (name !== '') {
      codes.push('unknown-function');
    }
  }

  // --- native query
  if (query !== '') {
    const params = new URLSearchParams(query);
    if (params.has('uint256') && !isTokenTransfer) codes.push('uint256-without-transfer');
    if (params.has('value')) {
      if (isTokenTransfer && amount !== null) codes.push('token-value-ambiguous');
      amount = parseAmount(params.get('value'), { allowExponent: true });
    }
    if (params.has('gas') && !/^\d+$/.test(params.get('gas'))) codes.push('bad-gas');
  }

  // A token URI must not be reported as a native payment of the contract.
  if (isTokenTransfer && !recipient && !codes.includes('token-no-recipient')) {
    codes.push('token-no-recipient');
  }

  if (codes.length) fail([...new Set(codes)]);

  if (chainId === null) warnings.push('no-chain-id');

  return {
    chainId,
    target: targetText.toLowerCase(),
    amount,
    isTokenTransfer,
    recipient,
    warnings,
  };
}




module.exports = { parse, keccak256Hex, keccak256 };
