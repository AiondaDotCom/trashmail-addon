"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // node_modules/@noble/curves/node_modules/@noble/hashes/utils.js
  function isBytes(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function anumber(n, title = "") {
    if (!Number.isSafeInteger(n) || n < 0) {
      const prefix = title && `"${title}" `;
      throw new Error(`${prefix}expected integer >= 0, got ${n}`);
    }
  }
  function abytes(value, length, title = "") {
    const bytes = isBytes(value);
    const len = value?.length;
    const needsLen = length !== void 0;
    if (!bytes || needsLen && len !== length) {
      const prefix = title && `"${title}" `;
      const ofLen = needsLen ? ` of length ${length}` : "";
      const got = bytes ? `length=${len}` : `type=${typeof value}`;
      throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
    }
    return value;
  }
  var hasHexBuiltin = /* @__PURE__ */ (() => (
    // @ts-ignore
    typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
  ))();
  var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  function bytesToHex(bytes) {
    abytes(bytes);
    if (hasHexBuiltin)
      return bytes.toHex();
    let hex = "";
    for (let i = 0; i < bytes.length; i++) {
      hex += hexes[bytes[i]];
    }
    return hex;
  }
  var asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
  function asciiToBase16(ch) {
    if (ch >= asciis._0 && ch <= asciis._9)
      return ch - asciis._0;
    if (ch >= asciis.A && ch <= asciis.F)
      return ch - (asciis.A - 10);
    if (ch >= asciis.a && ch <= asciis.f)
      return ch - (asciis.a - 10);
    return;
  }
  function hexToBytes(hex) {
    if (typeof hex !== "string")
      throw new Error("hex string expected, got " + typeof hex);
    if (hasHexBuiltin)
      return Uint8Array.fromHex(hex);
    const hl = hex.length;
    const al = hl / 2;
    if (hl % 2)
      throw new Error("hex string expected, got unpadded hex of length " + hl);
    const array = new Uint8Array(al);
    for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
      const n1 = asciiToBase16(hex.charCodeAt(hi));
      const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
      if (n1 === void 0 || n2 === void 0) {
        const char = hex[hi] + hex[hi + 1];
        throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
      }
      array[ai] = n1 * 16 + n2;
    }
    return array;
  }
  function randomBytes(bytesLength = 32) {
    const cr = typeof globalThis === "object" ? globalThis.crypto : null;
    if (typeof cr?.getRandomValues !== "function")
      throw new Error("crypto.getRandomValues must be defined");
    return cr.getRandomValues(new Uint8Array(bytesLength));
  }

  // node_modules/@noble/curves/utils.js
  var _0n = /* @__PURE__ */ BigInt(0);
  function abignumber(n) {
    if (typeof n === "bigint") {
      if (!isPosBig(n))
        throw new Error("positive bigint expected, got " + n);
    } else
      anumber(n);
    return n;
  }
  function hexToNumber(hex) {
    if (typeof hex !== "string")
      throw new Error("hex string expected, got " + typeof hex);
    return hex === "" ? _0n : BigInt("0x" + hex);
  }
  function bytesToNumberLE(bytes) {
    return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
  }
  function numberToBytesBE(n, len) {
    anumber(len);
    n = abignumber(n);
    const res = hexToBytes(n.toString(16).padStart(len * 2, "0"));
    if (res.length !== len)
      throw new Error("number too large");
    return res;
  }
  function numberToBytesLE(n, len) {
    return numberToBytesBE(n, len).reverse();
  }
  function copyBytes(bytes) {
    return Uint8Array.from(bytes);
  }
  var isPosBig = (n) => typeof n === "bigint" && _0n <= n;
  function inRange(n, min, max) {
    return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
  }
  function aInRange(title, n, min, max) {
    if (!inRange(n, min, max))
      throw new Error("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
  }
  function validateObject(object, fields = {}, optFields = {}) {
    if (!object || typeof object !== "object")
      throw new Error("expected valid options object");
    function checkField(fieldName, expectedType, isOpt) {
      const val = object[fieldName];
      if (isOpt && val === void 0)
        return;
      const current = typeof val;
      if (current !== expectedType || val === null)
        throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
    }
    const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
    iter(fields, false);
    iter(optFields, true);
  }

  // node_modules/@noble/curves/abstract/modular.js
  var _0n2 = /* @__PURE__ */ BigInt(0);
  function mod(a, b) {
    const result = a % b;
    return result >= _0n2 ? result : b + result;
  }
  function pow2(x, power, modulo) {
    let res = x;
    while (power-- > _0n2) {
      res *= res;
      res %= modulo;
    }
    return res;
  }

  // node_modules/@noble/curves/abstract/curve.js
  function createKeygen(randomSecretKey, getPublicKey) {
    return function keygen(seed) {
      const secretKey = randomSecretKey(seed);
      return { secretKey, publicKey: getPublicKey(secretKey) };
    };
  }

  // node_modules/@noble/curves/abstract/montgomery.js
  var _0n3 = BigInt(0);
  var _1n = BigInt(1);
  var _2n = BigInt(2);
  function validateOpts(curve) {
    validateObject(curve, {
      adjustScalarBytes: "function",
      powPminus2: "function"
    });
    return Object.freeze({ ...curve });
  }
  function montgomery(curveDef) {
    const CURVE = validateOpts(curveDef);
    const { P, type, adjustScalarBytes: adjustScalarBytes2, powPminus2, randomBytes: rand } = CURVE;
    const is25519 = type === "x25519";
    if (!is25519 && type !== "x448")
      throw new Error("invalid type");
    const randomBytes_ = rand || randomBytes;
    const montgomeryBits = is25519 ? 255 : 448;
    const fieldLen = is25519 ? 32 : 56;
    const Gu = is25519 ? BigInt(9) : BigInt(5);
    const a24 = is25519 ? BigInt(121665) : BigInt(39081);
    const minScalar = is25519 ? _2n ** BigInt(254) : _2n ** BigInt(447);
    const maxAdded = is25519 ? BigInt(8) * _2n ** BigInt(251) - _1n : BigInt(4) * _2n ** BigInt(445) - _1n;
    const maxScalar = minScalar + maxAdded + _1n;
    const modP = (n) => mod(n, P);
    const GuBytes = encodeU(Gu);
    function encodeU(u) {
      return numberToBytesLE(modP(u), fieldLen);
    }
    function decodeU(u) {
      const _u = copyBytes(abytes(u, fieldLen, "uCoordinate"));
      if (is25519)
        _u[31] &= 127;
      return modP(bytesToNumberLE(_u));
    }
    function decodeScalar(scalar) {
      return bytesToNumberLE(adjustScalarBytes2(copyBytes(abytes(scalar, fieldLen, "scalar"))));
    }
    function scalarMult(scalar, u) {
      const pu = montgomeryLadder(decodeU(u), decodeScalar(scalar));
      if (pu === _0n3)
        throw new Error("invalid private or public key received");
      return encodeU(pu);
    }
    function scalarMultBase(scalar) {
      return scalarMult(scalar, GuBytes);
    }
    const getPublicKey = scalarMultBase;
    const getSharedSecret = scalarMult;
    function cswap(swap, x_2, x_3) {
      const dummy = modP(swap * (x_2 - x_3));
      x_2 = modP(x_2 - dummy);
      x_3 = modP(x_3 + dummy);
      return { x_2, x_3 };
    }
    function montgomeryLadder(u, scalar) {
      aInRange("u", u, _0n3, P);
      aInRange("scalar", scalar, minScalar, maxScalar);
      const k = scalar;
      const x_1 = u;
      let x_2 = _1n;
      let z_2 = _0n3;
      let x_3 = u;
      let z_3 = _1n;
      let swap = _0n3;
      for (let t = BigInt(montgomeryBits - 1); t >= _0n3; t--) {
        const k_t = k >> t & _1n;
        swap ^= k_t;
        ({ x_2, x_3 } = cswap(swap, x_2, x_3));
        ({ x_2: z_2, x_3: z_3 } = cswap(swap, z_2, z_3));
        swap = k_t;
        const A = x_2 + z_2;
        const AA = modP(A * A);
        const B = x_2 - z_2;
        const BB = modP(B * B);
        const E = AA - BB;
        const C = x_3 + z_3;
        const D = x_3 - z_3;
        const DA = modP(D * A);
        const CB = modP(C * B);
        const dacb = DA + CB;
        const da_cb = DA - CB;
        x_3 = modP(dacb * dacb);
        z_3 = modP(x_1 * modP(da_cb * da_cb));
        x_2 = modP(AA * BB);
        z_2 = modP(E * (AA + modP(a24 * E)));
      }
      ({ x_2, x_3 } = cswap(swap, x_2, x_3));
      ({ x_2: z_2, x_3: z_3 } = cswap(swap, z_2, z_3));
      const z2 = powPminus2(z_2);
      return modP(x_2 * z2);
    }
    const lengths = {
      secretKey: fieldLen,
      publicKey: fieldLen,
      seed: fieldLen
    };
    const randomSecretKey = (seed = randomBytes_(fieldLen)) => {
      abytes(seed, lengths.seed, "seed");
      return seed;
    };
    const utils = { randomSecretKey };
    return Object.freeze({
      keygen: createKeygen(randomSecretKey, getPublicKey),
      getSharedSecret,
      getPublicKey,
      scalarMult,
      scalarMultBase,
      utils,
      GuBytes: GuBytes.slice(),
      lengths
    });
  }

  // node_modules/@noble/curves/ed25519.js
  var _1n2 = BigInt(1);
  var _2n2 = BigInt(2);
  var _3n = /* @__PURE__ */ BigInt(3);
  var _5n = BigInt(5);
  var _8n = BigInt(8);
  var ed25519_CURVE_p = BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
  function ed25519_pow_2_252_3(x) {
    const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
    const P = ed25519_CURVE_p;
    const x2 = x * x % P;
    const b2 = x2 * x % P;
    const b4 = pow2(b2, _2n2, P) * b2 % P;
    const b5 = pow2(b4, _1n2, P) * x % P;
    const b10 = pow2(b5, _5n, P) * b5 % P;
    const b20 = pow2(b10, _10n, P) * b10 % P;
    const b40 = pow2(b20, _20n, P) * b20 % P;
    const b80 = pow2(b40, _40n, P) * b40 % P;
    const b160 = pow2(b80, _80n, P) * b80 % P;
    const b240 = pow2(b160, _80n, P) * b80 % P;
    const b250 = pow2(b240, _10n, P) * b10 % P;
    const pow_p_5_8 = pow2(b250, _2n2, P) * x % P;
    return { pow_p_5_8, b2 };
  }
  function adjustScalarBytes(bytes) {
    bytes[0] &= 248;
    bytes[31] &= 127;
    bytes[31] |= 64;
    return bytes;
  }
  var x25519 = /* @__PURE__ */ (() => {
    const P = ed25519_CURVE_p;
    return montgomery({
      P,
      type: "x25519",
      powPminus2: (x) => {
        const { pow_p_5_8, b2 } = ed25519_pow_2_252_3(x);
        return mod(pow2(pow_p_5_8, _3n, P) * b2, P);
      },
      adjustScalarBytes
    });
  })();

  // node_modules/@noble/hashes/esm/utils.js
  function isBytes2(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function anumber2(n) {
    if (!Number.isSafeInteger(n) || n < 0)
      throw new Error("positive integer expected, got " + n);
  }
  function abytes2(b, ...lengths) {
    if (!isBytes2(b))
      throw new Error("Uint8Array expected");
    if (lengths.length > 0 && !lengths.includes(b.length))
      throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
  }
  function ahash(h) {
    if (typeof h !== "function" || typeof h.create !== "function")
      throw new Error("Hash should be wrapped by utils.createHasher");
    anumber2(h.outputLen);
    anumber2(h.blockLen);
  }
  function aexists(instance, checkFinished = true) {
    if (instance.destroyed)
      throw new Error("Hash instance has been destroyed");
    if (checkFinished && instance.finished)
      throw new Error("Hash#digest() has already been called");
  }
  function aoutput(out, instance) {
    abytes2(out);
    const min = instance.outputLen;
    if (out.length < min) {
      throw new Error("digestInto() expects output buffer of length at least " + min);
    }
  }
  function clean(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  function createView(arr) {
    return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  function rotr(word, shift) {
    return word << 32 - shift | word >>> shift;
  }
  function utf8ToBytes(str) {
    if (typeof str !== "string")
      throw new Error("string expected");
    return new Uint8Array(new TextEncoder().encode(str));
  }
  function toBytes(data) {
    if (typeof data === "string")
      data = utf8ToBytes(data);
    abytes2(data);
    return data;
  }
  var Hash = class {
  };
  function createHasher(hashCons) {
    const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
    const tmp = hashCons();
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.create = () => hashCons();
    return hashC;
  }

  // node_modules/@noble/hashes/esm/hmac.js
  var HMAC = class extends Hash {
    constructor(hash, _key) {
      super();
      this.finished = false;
      this.destroyed = false;
      ahash(hash);
      const key = toBytes(_key);
      this.iHash = hash.create();
      if (typeof this.iHash.update !== "function")
        throw new Error("Expected instance of class which extends utils.Hash");
      this.blockLen = this.iHash.blockLen;
      this.outputLen = this.iHash.outputLen;
      const blockLen = this.blockLen;
      const pad = new Uint8Array(blockLen);
      pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54;
      this.iHash.update(pad);
      this.oHash = hash.create();
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54 ^ 92;
      this.oHash.update(pad);
      clean(pad);
    }
    update(buf) {
      aexists(this);
      this.iHash.update(buf);
      return this;
    }
    digestInto(out) {
      aexists(this);
      abytes2(out, this.outputLen);
      this.finished = true;
      this.iHash.digestInto(out);
      this.oHash.update(out);
      this.oHash.digestInto(out);
      this.destroy();
    }
    digest() {
      const out = new Uint8Array(this.oHash.outputLen);
      this.digestInto(out);
      return out;
    }
    _cloneInto(to) {
      to || (to = Object.create(Object.getPrototypeOf(this), {}));
      const { oHash, iHash, finished, destroyed, blockLen, outputLen } = this;
      to = to;
      to.finished = finished;
      to.destroyed = destroyed;
      to.blockLen = blockLen;
      to.outputLen = outputLen;
      to.oHash = oHash._cloneInto(to.oHash);
      to.iHash = iHash._cloneInto(to.iHash);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
    destroy() {
      this.destroyed = true;
      this.oHash.destroy();
      this.iHash.destroy();
    }
  };
  var hmac = (hash, key, message2) => new HMAC(hash, key).update(message2).digest();
  hmac.create = (hash, key) => new HMAC(hash, key);

  // node_modules/@noble/hashes/esm/hkdf.js
  function extract(hash, ikm, salt) {
    ahash(hash);
    if (salt === void 0)
      salt = new Uint8Array(hash.outputLen);
    return hmac(hash, toBytes(salt), toBytes(ikm));
  }
  var HKDF_COUNTER = /* @__PURE__ */ Uint8Array.from([0]);
  var EMPTY_BUFFER = /* @__PURE__ */ Uint8Array.of();
  function expand(hash, prk, info, length = 32) {
    ahash(hash);
    anumber2(length);
    const olen = hash.outputLen;
    if (length > 255 * olen)
      throw new Error("Length should be <= 255*HashLen");
    const blocks = Math.ceil(length / olen);
    if (info === void 0)
      info = EMPTY_BUFFER;
    const okm = new Uint8Array(blocks * olen);
    const HMAC2 = hmac.create(hash, prk);
    const HMACTmp = HMAC2._cloneInto();
    const T = new Uint8Array(HMAC2.outputLen);
    for (let counter = 0; counter < blocks; counter++) {
      HKDF_COUNTER[0] = counter + 1;
      HMACTmp.update(counter === 0 ? EMPTY_BUFFER : T).update(info).update(HKDF_COUNTER).digestInto(T);
      okm.set(T, olen * counter);
      HMAC2._cloneInto(HMACTmp);
    }
    HMAC2.destroy();
    HMACTmp.destroy();
    clean(T, HKDF_COUNTER);
    return okm.slice(0, length);
  }
  var hkdf = (hash, ikm, salt, info, length) => expand(hash, extract(hash, ikm, salt), info, length);

  // node_modules/@noble/hashes/esm/_md.js
  function setBigUint64(view, byteOffset, value, isLE2) {
    if (typeof view.setBigUint64 === "function")
      return view.setBigUint64(byteOffset, value, isLE2);
    const _32n2 = BigInt(32);
    const _u32_max = BigInt(4294967295);
    const wh = Number(value >> _32n2 & _u32_max);
    const wl = Number(value & _u32_max);
    const h = isLE2 ? 4 : 0;
    const l = isLE2 ? 0 : 4;
    view.setUint32(byteOffset + h, wh, isLE2);
    view.setUint32(byteOffset + l, wl, isLE2);
  }
  function Chi(a, b, c) {
    return a & b ^ ~a & c;
  }
  function Maj(a, b, c) {
    return a & b ^ a & c ^ b & c;
  }
  var HashMD = class extends Hash {
    constructor(blockLen, outputLen, padOffset, isLE2) {
      super();
      this.finished = false;
      this.length = 0;
      this.pos = 0;
      this.destroyed = false;
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE2;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView(this.buffer);
    }
    update(data) {
      aexists(this);
      data = toBytes(data);
      abytes2(data);
      const { view, buffer, blockLen } = this;
      const len = data.length;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          const dataView = createView(data);
          for (; blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          continue;
        }
        buffer.set(data.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
        }
      }
      this.length += data.length;
      this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE: isLE2 } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      clean(this.buffer.subarray(pos));
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        pos = 0;
      }
      for (let i = pos; i < blockLen; i++)
        buffer[i] = 0;
      setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE2);
      this.process(view, 0);
      const oview = createView(out);
      const len = this.outputLen;
      if (len % 4)
        throw new Error("_sha2: outputLen should be aligned to 32bit");
      const outLen = len / 4;
      const state = this.get();
      if (outLen > state.length)
        throw new Error("_sha2: outputLen bigger than state");
      for (let i = 0; i < outLen; i++)
        oview.setUint32(4 * i, state[i], isLE2);
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneInto(to) {
      to || (to = new this.constructor());
      to.set(...this.get());
      const { blockLen, buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (length % blockLen)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);

  // node_modules/@noble/hashes/esm/sha2.js
  var SHA256_K = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
  var SHA256 = class extends HashMD {
    constructor(outputLen = 32) {
      super(64, outputLen, 8, false);
      this.A = SHA256_IV[0] | 0;
      this.B = SHA256_IV[1] | 0;
      this.C = SHA256_IV[2] | 0;
      this.D = SHA256_IV[3] | 0;
      this.E = SHA256_IV[4] | 0;
      this.F = SHA256_IV[5] | 0;
      this.G = SHA256_IV[6] | 0;
      this.H = SHA256_IV[7] | 0;
    }
    get() {
      const { A, B, C, D, E, F: F2, G, H } = this;
      return [A, B, C, D, E, F2, G, H];
    }
    // prettier-ignore
    set(A, B, C, D, E, F2, G, H) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F2 | 0;
      this.G = G | 0;
      this.H = H | 0;
    }
    process(view, offset) {
      for (let i = 0; i < 16; i++, offset += 4)
        SHA256_W[i] = view.getUint32(offset, false);
      for (let i = 16; i < 64; i++) {
        const W15 = SHA256_W[i - 15];
        const W2 = SHA256_W[i - 2];
        const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
        const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
        SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
      }
      let { A, B, C, D, E, F: F2, G, H } = this;
      for (let i = 0; i < 64; i++) {
        const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        const T1 = H + sigma1 + Chi(E, F2, G) + SHA256_K[i] + SHA256_W[i] | 0;
        const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        const T2 = sigma0 + Maj(A, B, C) | 0;
        H = G;
        G = F2;
        F2 = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F2 = F2 + this.F | 0;
      G = G + this.G | 0;
      H = H + this.H | 0;
      this.set(A, B, C, D, E, F2, G, H);
    }
    roundClean() {
      clean(SHA256_W);
    }
    destroy() {
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean(this.buffer);
    }
  };
  var sha256 = /* @__PURE__ */ createHasher(() => new SHA256());

  // node_modules/@noble/hashes/esm/sha256.js
  var sha2562 = sha256;

  // node_modules/@noble/post-quantum/node_modules/@noble/hashes/_u64.js
  var U32_MASK64 = /* @__PURE__ */ BigInt(2 ** 32 - 1);
  var _32n = /* @__PURE__ */ BigInt(32);
  function fromBig(n, le = false) {
    if (le)
      return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
    return { h: Number(n >> _32n & U32_MASK64) | 0, l: Number(n & U32_MASK64) | 0 };
  }
  function split(lst, le = false) {
    const len = lst.length;
    let Ah = new Uint32Array(len);
    let Al = new Uint32Array(len);
    for (let i = 0; i < len; i++) {
      const { h, l } = fromBig(lst[i], le);
      [Ah[i], Al[i]] = [h, l];
    }
    return [Ah, Al];
  }
  var rotlSH = (h, l, s) => h << s | l >>> 32 - s;
  var rotlSL = (h, l, s) => l << s | h >>> 32 - s;
  var rotlBH = (h, l, s) => l << s - 32 | h >>> 64 - s;
  var rotlBL = (h, l, s) => h << s - 32 | l >>> 64 - s;

  // node_modules/@noble/post-quantum/node_modules/@noble/hashes/utils.js
  function isBytes3(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function anumber3(n, title = "") {
    if (!Number.isSafeInteger(n) || n < 0) {
      const prefix = title && `"${title}" `;
      throw new Error(`${prefix}expected integer >= 0, got ${n}`);
    }
  }
  function abytes3(value, length, title = "") {
    const bytes = isBytes3(value);
    const len = value?.length;
    const needsLen = length !== void 0;
    if (!bytes || needsLen && len !== length) {
      const prefix = title && `"${title}" `;
      const ofLen = needsLen ? ` of length ${length}` : "";
      const got = bytes ? `length=${len}` : `type=${typeof value}`;
      throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
    }
    return value;
  }
  function aexists2(instance, checkFinished = true) {
    if (instance.destroyed)
      throw new Error("Hash instance has been destroyed");
    if (checkFinished && instance.finished)
      throw new Error("Hash#digest() has already been called");
  }
  function aoutput2(out, instance) {
    abytes3(out, void 0, "digestInto() output");
    const min = instance.outputLen;
    if (out.length < min) {
      throw new Error('"digestInto() output" expected to be of length >=' + min);
    }
  }
  function u32(arr) {
    return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
  }
  function clean2(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  var isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
  function byteSwap(word) {
    return word << 24 & 4278190080 | word << 8 & 16711680 | word >>> 8 & 65280 | word >>> 24 & 255;
  }
  function byteSwap32(arr) {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = byteSwap(arr[i]);
    }
    return arr;
  }
  var swap32IfBE = isLE ? (u) => u : byteSwap32;
  function createHasher2(hashCons, info = {}) {
    const hashC = (msg, opts2) => hashCons(opts2).update(msg).digest();
    const tmp = hashCons(void 0);
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.create = (opts2) => hashCons(opts2);
    Object.assign(hashC, info);
    return Object.freeze(hashC);
  }
  function randomBytes2(bytesLength = 32) {
    const cr = typeof globalThis === "object" ? globalThis.crypto : null;
    if (typeof cr?.getRandomValues !== "function")
      throw new Error("crypto.getRandomValues must be defined");
    return cr.getRandomValues(new Uint8Array(bytesLength));
  }
  var oidNist = (suffix) => ({
    oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
  });

  // node_modules/@noble/post-quantum/node_modules/@noble/hashes/sha3.js
  var _0n4 = BigInt(0);
  var _1n3 = BigInt(1);
  var _2n3 = BigInt(2);
  var _7n = BigInt(7);
  var _256n = BigInt(256);
  var _0x71n = BigInt(113);
  var SHA3_PI = [];
  var SHA3_ROTL = [];
  var _SHA3_IOTA = [];
  for (let round = 0, R = _1n3, x = 1, y = 0; round < 24; round++) {
    [x, y] = [y, (2 * x + 3 * y) % 5];
    SHA3_PI.push(2 * (5 * y + x));
    SHA3_ROTL.push((round + 1) * (round + 2) / 2 % 64);
    let t = _0n4;
    for (let j = 0; j < 7; j++) {
      R = (R << _1n3 ^ (R >> _7n) * _0x71n) % _256n;
      if (R & _2n3)
        t ^= _1n3 << (_1n3 << BigInt(j)) - _1n3;
    }
    _SHA3_IOTA.push(t);
  }
  var IOTAS = split(_SHA3_IOTA, true);
  var SHA3_IOTA_H = IOTAS[0];
  var SHA3_IOTA_L = IOTAS[1];
  var rotlH = (h, l, s) => s > 32 ? rotlBH(h, l, s) : rotlSH(h, l, s);
  var rotlL = (h, l, s) => s > 32 ? rotlBL(h, l, s) : rotlSL(h, l, s);
  function keccakP(s, rounds = 24) {
    const B = new Uint32Array(5 * 2);
    for (let round = 24 - rounds; round < 24; round++) {
      for (let x = 0; x < 10; x++)
        B[x] = s[x] ^ s[x + 10] ^ s[x + 20] ^ s[x + 30] ^ s[x + 40];
      for (let x = 0; x < 10; x += 2) {
        const idx1 = (x + 8) % 10;
        const idx0 = (x + 2) % 10;
        const B0 = B[idx0];
        const B1 = B[idx0 + 1];
        const Th = rotlH(B0, B1, 1) ^ B[idx1];
        const Tl = rotlL(B0, B1, 1) ^ B[idx1 + 1];
        for (let y = 0; y < 50; y += 10) {
          s[x + y] ^= Th;
          s[x + y + 1] ^= Tl;
        }
      }
      let curH = s[2];
      let curL = s[3];
      for (let t = 0; t < 24; t++) {
        const shift = SHA3_ROTL[t];
        const Th = rotlH(curH, curL, shift);
        const Tl = rotlL(curH, curL, shift);
        const PI = SHA3_PI[t];
        curH = s[PI];
        curL = s[PI + 1];
        s[PI] = Th;
        s[PI + 1] = Tl;
      }
      for (let y = 0; y < 50; y += 10) {
        for (let x = 0; x < 10; x++)
          B[x] = s[y + x];
        for (let x = 0; x < 10; x++)
          s[y + x] ^= ~B[(x + 2) % 10] & B[(x + 4) % 10];
      }
      s[0] ^= SHA3_IOTA_H[round];
      s[1] ^= SHA3_IOTA_L[round];
    }
    clean2(B);
  }
  var Keccak = class _Keccak {
    // NOTE: we accept arguments in bytes instead of bits here.
    constructor(blockLen, suffix, outputLen, enableXOF = false, rounds = 24) {
      __publicField(this, "state");
      __publicField(this, "pos", 0);
      __publicField(this, "posOut", 0);
      __publicField(this, "finished", false);
      __publicField(this, "state32");
      __publicField(this, "destroyed", false);
      __publicField(this, "blockLen");
      __publicField(this, "suffix");
      __publicField(this, "outputLen");
      __publicField(this, "enableXOF", false);
      __publicField(this, "rounds");
      this.blockLen = blockLen;
      this.suffix = suffix;
      this.outputLen = outputLen;
      this.enableXOF = enableXOF;
      this.rounds = rounds;
      anumber3(outputLen, "outputLen");
      if (!(0 < blockLen && blockLen < 200))
        throw new Error("only keccak-f1600 function is supported");
      this.state = new Uint8Array(200);
      this.state32 = u32(this.state);
    }
    clone() {
      return this._cloneInto();
    }
    keccak() {
      swap32IfBE(this.state32);
      keccakP(this.state32, this.rounds);
      swap32IfBE(this.state32);
      this.posOut = 0;
      this.pos = 0;
    }
    update(data) {
      aexists2(this);
      abytes3(data);
      const { blockLen, state } = this;
      const len = data.length;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        for (let i = 0; i < take; i++)
          state[this.pos++] ^= data[pos++];
        if (this.pos === blockLen)
          this.keccak();
      }
      return this;
    }
    finish() {
      if (this.finished)
        return;
      this.finished = true;
      const { state, suffix, pos, blockLen } = this;
      state[pos] ^= suffix;
      if ((suffix & 128) !== 0 && pos === blockLen - 1)
        this.keccak();
      state[blockLen - 1] ^= 128;
      this.keccak();
    }
    writeInto(out) {
      aexists2(this, false);
      abytes3(out);
      this.finish();
      const bufferOut = this.state;
      const { blockLen } = this;
      for (let pos = 0, len = out.length; pos < len; ) {
        if (this.posOut >= blockLen)
          this.keccak();
        const take = Math.min(blockLen - this.posOut, len - pos);
        out.set(bufferOut.subarray(this.posOut, this.posOut + take), pos);
        this.posOut += take;
        pos += take;
      }
      return out;
    }
    xofInto(out) {
      if (!this.enableXOF)
        throw new Error("XOF is not possible for this instance");
      return this.writeInto(out);
    }
    xof(bytes) {
      anumber3(bytes);
      return this.xofInto(new Uint8Array(bytes));
    }
    digestInto(out) {
      aoutput2(out, this);
      if (this.finished)
        throw new Error("digest() was already called");
      this.writeInto(out);
      this.destroy();
      return out;
    }
    digest() {
      return this.digestInto(new Uint8Array(this.outputLen));
    }
    destroy() {
      this.destroyed = true;
      clean2(this.state);
    }
    _cloneInto(to) {
      const { blockLen, suffix, outputLen, rounds, enableXOF } = this;
      to || (to = new _Keccak(blockLen, suffix, outputLen, enableXOF, rounds));
      to.state32.set(this.state32);
      to.pos = this.pos;
      to.posOut = this.posOut;
      to.finished = this.finished;
      to.rounds = rounds;
      to.suffix = suffix;
      to.outputLen = outputLen;
      to.enableXOF = enableXOF;
      to.destroyed = this.destroyed;
      return to;
    }
  };
  var genKeccak = (suffix, blockLen, outputLen, info = {}) => createHasher2(() => new Keccak(blockLen, suffix, outputLen), info);
  var sha3_256 = /* @__PURE__ */ genKeccak(
    6,
    136,
    32,
    /* @__PURE__ */ oidNist(8)
  );
  var sha3_512 = /* @__PURE__ */ genKeccak(
    6,
    72,
    64,
    /* @__PURE__ */ oidNist(10)
  );
  var genShake = (suffix, blockLen, outputLen, info = {}) => createHasher2((opts2 = {}) => new Keccak(blockLen, suffix, opts2.dkLen === void 0 ? outputLen : opts2.dkLen, true), info);
  var shake128 = /* @__PURE__ */ genShake(31, 168, 16, /* @__PURE__ */ oidNist(11));
  var shake256 = /* @__PURE__ */ genShake(31, 136, 32, /* @__PURE__ */ oidNist(12));

  // node_modules/@noble/curves/abstract/fft.js
  function checkU32(n) {
    if (!Number.isSafeInteger(n) || n < 0 || n > 4294967295)
      throw new Error("wrong u32 integer:" + n);
    return n;
  }
  function isPowerOfTwo(x) {
    checkU32(x);
    return (x & x - 1) === 0 && x !== 0;
  }
  function reverseBits(n, bits) {
    checkU32(n);
    let reversed = 0;
    for (let i = 0; i < bits; i++, n >>>= 1)
      reversed = reversed << 1 | n & 1;
    return reversed;
  }
  function log2(n) {
    checkU32(n);
    return 31 - Math.clz32(n);
  }
  function bitReversalInplace(values) {
    const n = values.length;
    if (n < 2 || !isPowerOfTwo(n))
      throw new Error("n must be a power of 2 and greater than 1. Got " + n);
    const bits = log2(n);
    for (let i = 0; i < n; i++) {
      const j = reverseBits(i, bits);
      if (i < j) {
        const tmp = values[i];
        values[i] = values[j];
        values[j] = tmp;
      }
    }
    return values;
  }
  var FFTCore = (F2, coreOpts) => {
    const { N: N2, roots, dit, invertButterflies = false, skipStages = 0, brp = true } = coreOpts;
    const bits = log2(N2);
    if (!isPowerOfTwo(N2))
      throw new Error("FFT: Polynomial size should be power of two");
    const isDit = dit !== invertButterflies;
    isDit;
    return (values) => {
      if (values.length !== N2)
        throw new Error("FFT: wrong Polynomial length");
      if (dit && brp)
        bitReversalInplace(values);
      for (let i = 0, g = 1; i < bits - skipStages; i++) {
        const s = dit ? i + 1 + skipStages : bits - i;
        const m = 1 << s;
        const m2 = m >> 1;
        const stride = N2 >> s;
        for (let k = 0; k < N2; k += m) {
          for (let j = 0, grp = g++; j < m2; j++) {
            const rootPos = invertButterflies ? dit ? N2 - grp : grp : j * stride;
            const i0 = k + j;
            const i1 = k + j + m2;
            const omega = roots[rootPos];
            const b = values[i1];
            const a = values[i0];
            if (isDit) {
              const t = F2.mul(b, omega);
              values[i0] = F2.add(a, t);
              values[i1] = F2.sub(a, t);
            } else if (invertButterflies) {
              values[i0] = F2.add(b, a);
              values[i1] = F2.mul(F2.sub(b, a), omega);
            } else {
              values[i0] = F2.add(a, b);
              values[i1] = F2.mul(F2.sub(a, b), omega);
            }
          }
        }
      }
      if (!dit && brp)
        bitReversalInplace(values);
      return values;
    };
  };

  // node_modules/@noble/post-quantum/utils.js
  var randomBytes3 = randomBytes2;
  function equalBytes(a, b) {
    if (a.length !== b.length)
      return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++)
      diff |= a[i] ^ b[i];
    return diff === 0;
  }
  function copyBytes2(bytes) {
    return Uint8Array.from(bytes);
  }
  function splitCoder(label, ...lengths) {
    const getLength = (c) => typeof c === "number" ? c : c.bytesLen;
    const bytesLen = lengths.reduce((sum, a) => sum + getLength(a), 0);
    return {
      bytesLen,
      encode: (bufs) => {
        const res = new Uint8Array(bytesLen);
        for (let i = 0, pos = 0; i < lengths.length; i++) {
          const c = lengths[i];
          const l = getLength(c);
          const b = typeof c === "number" ? bufs[i] : c.encode(bufs[i]);
          abytes3(b, l, label);
          res.set(b, pos);
          if (typeof c !== "number")
            b.fill(0);
          pos += l;
        }
        return res;
      },
      decode: (buf) => {
        abytes3(buf, bytesLen, label);
        const res = [];
        for (const c of lengths) {
          const l = getLength(c);
          const b = buf.subarray(0, l);
          res.push(typeof c === "number" ? b : c.decode(b));
          buf = buf.subarray(l);
        }
        return res;
      }
    };
  }
  function vecCoder(c, vecLen) {
    const bytesLen = vecLen * c.bytesLen;
    return {
      bytesLen,
      encode: (u) => {
        if (u.length !== vecLen)
          throw new Error(`vecCoder.encode: wrong length=${u.length}. Expected: ${vecLen}`);
        const res = new Uint8Array(bytesLen);
        for (let i = 0, pos = 0; i < u.length; i++) {
          const b = c.encode(u[i]);
          res.set(b, pos);
          b.fill(0);
          pos += b.length;
        }
        return res;
      },
      decode: (a) => {
        abytes3(a, bytesLen);
        const r = [];
        for (let i = 0; i < a.length; i += c.bytesLen)
          r.push(c.decode(a.subarray(i, i + c.bytesLen)));
        return r;
      }
    };
  }
  function cleanBytes(...list) {
    for (const t of list) {
      if (Array.isArray(t))
        for (const b of t)
          b.fill(0);
      else
        t.fill(0);
    }
  }
  function getMask(bits) {
    return (1 << bits) - 1;
  }
  var EMPTY = Uint8Array.of();

  // node_modules/@noble/post-quantum/_crystals.js
  var genCrystals = (opts2) => {
    const { newPoly, N: N2, Q: Q2, F: F2, ROOT_OF_UNITY: ROOT_OF_UNITY2, brvBits, isKyber } = opts2;
    const mod3 = (a, modulo = Q2) => {
      const result = a % modulo | 0;
      return (result >= 0 ? result | 0 : modulo + result | 0) | 0;
    };
    const smod = (a, modulo = Q2) => {
      const r = mod3(a, modulo) | 0;
      return (r > modulo >> 1 ? r - modulo | 0 : r) | 0;
    };
    function getZettas() {
      const out = newPoly(N2);
      for (let i = 0; i < N2; i++) {
        const b = reverseBits(i, brvBits);
        const p = BigInt(ROOT_OF_UNITY2) ** BigInt(b) % BigInt(Q2);
        out[i] = Number(p) | 0;
      }
      return out;
    }
    const nttZetas2 = getZettas();
    const field = {
      add: (a, b) => mod3((a | 0) + (b | 0)) | 0,
      sub: (a, b) => mod3((a | 0) - (b | 0)) | 0,
      mul: (a, b) => mod3((a | 0) * (b | 0)) | 0,
      inv: (_a) => {
        throw new Error("not implemented");
      }
    };
    const nttOpts = {
      N: N2,
      roots: nttZetas2,
      invertButterflies: true,
      skipStages: isKyber ? 1 : 0,
      brp: false
    };
    const dif = FFTCore(field, { dit: false, ...nttOpts });
    const dit = FFTCore(field, { dit: true, ...nttOpts });
    const NTT2 = {
      encode: (r) => {
        return dif(r);
      },
      decode: (r) => {
        dit(r);
        for (let i = 0; i < r.length; i++)
          r[i] = mod3(F2 * r[i]);
        return r;
      }
    };
    const bitsCoder2 = (d, c) => {
      const mask = getMask(d);
      const bytesLen = d * (N2 / 8);
      return {
        bytesLen,
        encode: (poly) => {
          const r = new Uint8Array(bytesLen);
          for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < poly.length; i++) {
            buf |= (c.encode(poly[i]) & mask) << bufLen;
            bufLen += d;
            for (; bufLen >= 8; bufLen -= 8, buf >>= 8)
              r[pos++] = buf & getMask(bufLen);
          }
          return r;
        },
        decode: (bytes) => {
          const r = newPoly(N2);
          for (let i = 0, buf = 0, bufLen = 0, pos = 0; i < bytes.length; i++) {
            buf |= bytes[i] << bufLen;
            bufLen += 8;
            for (; bufLen >= d; bufLen -= d, buf >>= d)
              r[pos++] = c.decode(buf & mask);
          }
          return r;
        }
      };
    };
    return { mod: mod3, smod, nttZetas: nttZetas2, NTT: NTT2, bitsCoder: bitsCoder2 };
  };
  var createXofShake = (shake) => (seed, blockLen) => {
    if (!blockLen)
      blockLen = shake.blockLen;
    const _seed = new Uint8Array(seed.length + 2);
    _seed.set(seed);
    const seedLen = seed.length;
    const buf = new Uint8Array(blockLen);
    let h = shake.create({});
    let calls = 0;
    let xofs = 0;
    return {
      stats: () => ({ calls, xofs }),
      get: (x, y) => {
        _seed[seedLen + 0] = x;
        _seed[seedLen + 1] = y;
        h.destroy();
        h = shake.create({}).update(_seed);
        calls++;
        return () => {
          xofs++;
          return h.xofInto(buf);
        };
      },
      clean: () => {
        h.destroy();
        cleanBytes(buf, _seed);
      }
    };
  };
  var XOF128 = /* @__PURE__ */ createXofShake(shake128);

  // node_modules/@noble/post-quantum/ml-kem.js
  var N = 256;
  var Q = 3329;
  var F = 3303;
  var ROOT_OF_UNITY = 17;
  var { mod: mod2, nttZetas, NTT, bitsCoder } = genCrystals({
    N,
    Q,
    F,
    ROOT_OF_UNITY,
    newPoly: (n) => new Uint16Array(n),
    brvBits: 7,
    isKyber: true
  });
  var PARAMS = {
    512: { N, Q, K: 2, ETA1: 3, ETA2: 2, du: 10, dv: 4, RBGstrength: 128 },
    768: { N, Q, K: 3, ETA1: 2, ETA2: 2, du: 10, dv: 4, RBGstrength: 192 },
    1024: { N, Q, K: 4, ETA1: 2, ETA2: 2, du: 11, dv: 5, RBGstrength: 256 }
  };
  var compress = (d) => {
    if (d >= 12)
      return { encode: (i) => i, decode: (i) => i };
    const a = 2 ** (d - 1);
    return {
      // const compress = (i: number) => round((2 ** d / Q) * i) % 2 ** d;
      encode: (i) => ((i << d) + Q / 2) / Q,
      // const decompress = (i: number) => round((Q / 2 ** d) * i);
      decode: (i) => i * Q + a >>> d
    };
  };
  var polyCoder = (d) => bitsCoder(d, compress(d));
  function polyAdd(a, b) {
    for (let i = 0; i < N; i++)
      a[i] = mod2(a[i] + b[i]);
  }
  function polySub(a, b) {
    for (let i = 0; i < N; i++)
      a[i] = mod2(a[i] - b[i]);
  }
  function BaseCaseMultiply(a0, a1, b0, b1, zeta) {
    const c0 = mod2(a1 * b1 * zeta + a0 * b0);
    const c1 = mod2(a0 * b1 + a1 * b0);
    return { c0, c1 };
  }
  function MultiplyNTTs(f, g) {
    for (let i = 0; i < N / 2; i++) {
      let z = nttZetas[64 + (i >> 1)];
      if (i & 1)
        z = -z;
      const { c0, c1 } = BaseCaseMultiply(f[2 * i + 0], f[2 * i + 1], g[2 * i + 0], g[2 * i + 1], z);
      f[2 * i + 0] = c0;
      f[2 * i + 1] = c1;
    }
    return f;
  }
  function SampleNTT(xof) {
    const r = new Uint16Array(N);
    for (let j = 0; j < N; ) {
      const b = xof();
      if (b.length % 3)
        throw new Error("SampleNTT: unaligned block");
      for (let i = 0; j < N && i + 3 <= b.length; i += 3) {
        const d1 = (b[i + 0] >> 0 | b[i + 1] << 8) & 4095;
        const d2 = (b[i + 1] >> 4 | b[i + 2] << 4) & 4095;
        if (d1 < Q)
          r[j++] = d1;
        if (j < N && d2 < Q)
          r[j++] = d2;
      }
    }
    return r;
  }
  function sampleCBD(PRF, seed, nonce2, eta) {
    const buf = PRF(eta * N / 4, seed, nonce2);
    const r = new Uint16Array(N);
    const b32 = u32(buf);
    let len = 0;
    for (let i = 0, p = 0, bb = 0, t0 = 0; i < b32.length; i++) {
      let b = b32[i];
      for (let j = 0; j < 32; j++) {
        bb += b & 1;
        b >>= 1;
        len += 1;
        if (len === eta) {
          t0 = bb;
          bb = 0;
        } else if (len === 2 * eta) {
          r[p++] = mod2(t0 - bb);
          bb = 0;
          len = 0;
        }
      }
    }
    if (len)
      throw new Error(`sampleCBD: leftover bits: ${len}`);
    return r;
  }
  var genKPKE = (opts2) => {
    const { K, PRF, XOF, HASH512, ETA1, ETA2, du, dv } = opts2;
    const poly1 = polyCoder(1);
    const polyV = polyCoder(dv);
    const polyU = polyCoder(du);
    const publicCoder = splitCoder("publicKey", vecCoder(polyCoder(12), K), 32);
    const secretCoder = vecCoder(polyCoder(12), K);
    const cipherCoder = splitCoder("ciphertext", vecCoder(polyU, K), polyV);
    const seedCoder = splitCoder("seed", 32, 32);
    return {
      secretCoder,
      lengths: {
        secretKey: secretCoder.bytesLen,
        publicKey: publicCoder.bytesLen,
        cipherText: cipherCoder.bytesLen
      },
      keygen: (seed) => {
        abytes3(seed, 32, "seed");
        const seedDst = new Uint8Array(33);
        seedDst.set(seed);
        seedDst[32] = K;
        const seedHash = HASH512(seedDst);
        const [rho, sigma] = seedCoder.decode(seedHash);
        const sHat = [];
        const tHat = [];
        for (let i = 0; i < K; i++)
          sHat.push(NTT.encode(sampleCBD(PRF, sigma, i, ETA1)));
        const x = XOF(rho);
        for (let i = 0; i < K; i++) {
          const e = NTT.encode(sampleCBD(PRF, sigma, K + i, ETA1));
          for (let j = 0; j < K; j++) {
            const aji = SampleNTT(x.get(j, i));
            polyAdd(e, MultiplyNTTs(aji, sHat[j]));
          }
          tHat.push(e);
        }
        x.clean();
        const res = {
          publicKey: publicCoder.encode([tHat, rho]),
          secretKey: secretCoder.encode(sHat)
        };
        cleanBytes(rho, sigma, sHat, tHat, seedDst, seedHash);
        return res;
      },
      encrypt: (publicKey, msg, seed) => {
        const [tHat, rho] = publicCoder.decode(publicKey);
        const rHat = [];
        for (let i = 0; i < K; i++)
          rHat.push(NTT.encode(sampleCBD(PRF, seed, i, ETA1)));
        const x = XOF(rho);
        const tmp2 = new Uint16Array(N);
        const u = [];
        for (let i = 0; i < K; i++) {
          const e1 = sampleCBD(PRF, seed, K + i, ETA2);
          const tmp = new Uint16Array(N);
          for (let j = 0; j < K; j++) {
            const aij = SampleNTT(x.get(i, j));
            polyAdd(tmp, MultiplyNTTs(aij, rHat[j]));
          }
          polyAdd(e1, NTT.decode(tmp));
          u.push(e1);
          polyAdd(tmp2, MultiplyNTTs(tHat[i], rHat[i]));
          cleanBytes(tmp);
        }
        x.clean();
        const e2 = sampleCBD(PRF, seed, 2 * K, ETA2);
        polyAdd(e2, NTT.decode(tmp2));
        const v = poly1.decode(msg);
        polyAdd(v, e2);
        cleanBytes(tHat, rHat, tmp2, e2);
        return cipherCoder.encode([u, v]);
      },
      decrypt: (cipherText, privateKey) => {
        const [u, v] = cipherCoder.decode(cipherText);
        const sk = secretCoder.decode(privateKey);
        const tmp = new Uint16Array(N);
        for (let i = 0; i < K; i++)
          polyAdd(tmp, MultiplyNTTs(sk[i], NTT.encode(u[i])));
        polySub(v, NTT.decode(tmp));
        cleanBytes(tmp, sk, u);
        return poly1.encode(v);
      }
    };
  };
  function createKyber(opts2) {
    const KPKE = genKPKE(opts2);
    const { HASH256, HASH512, KDF } = opts2;
    const { secretCoder: KPKESecretCoder, lengths } = KPKE;
    const secretCoder = splitCoder("secretKey", lengths.secretKey, lengths.publicKey, 32, 32);
    const msgLen = 32;
    const seedLen = 64;
    return {
      info: { type: "ml-kem" },
      lengths: {
        ...lengths,
        seed: 64,
        msg: msgLen,
        msgRand: msgLen,
        secretKey: secretCoder.bytesLen
      },
      keygen: (seed = randomBytes3(seedLen)) => {
        abytes3(seed, seedLen, "seed");
        const { publicKey, secretKey: sk } = KPKE.keygen(seed.subarray(0, 32));
        const publicKeyHash = HASH256(publicKey);
        const secretKey = secretCoder.encode([sk, publicKey, publicKeyHash, seed.subarray(32)]);
        cleanBytes(sk, publicKeyHash);
        return { publicKey, secretKey };
      },
      getPublicKey: (secretKey) => {
        const [_sk, publicKey, _publicKeyHash, _z] = secretCoder.decode(secretKey);
        return Uint8Array.from(publicKey);
      },
      encapsulate: (publicKey, msg = randomBytes3(msgLen)) => {
        abytes3(publicKey, lengths.publicKey, "publicKey");
        abytes3(msg, msgLen, "message");
        const eke = publicKey.subarray(0, 384 * opts2.K);
        const ek = KPKESecretCoder.encode(KPKESecretCoder.decode(copyBytes2(eke)));
        if (!equalBytes(ek, eke)) {
          cleanBytes(ek);
          throw new Error("ML-KEM.encapsulate: wrong publicKey modulus");
        }
        cleanBytes(ek);
        const kr = HASH512.create().update(msg).update(HASH256(publicKey)).digest();
        const cipherText = KPKE.encrypt(publicKey, msg, kr.subarray(32, 64));
        cleanBytes(kr.subarray(32));
        return { cipherText, sharedSecret: kr.subarray(0, 32) };
      },
      decapsulate: (cipherText, secretKey) => {
        abytes3(secretKey, secretCoder.bytesLen, "secretKey");
        abytes3(cipherText, lengths.cipherText, "cipherText");
        const k768 = secretCoder.bytesLen - 96;
        const start = k768 + 32;
        const test = HASH256(secretKey.subarray(k768 / 2, start));
        if (!equalBytes(test, secretKey.subarray(start, start + 32)))
          throw new Error("invalid secretKey: hash check failed");
        const [sk, publicKey, publicKeyHash, z] = secretCoder.decode(secretKey);
        const msg = KPKE.decrypt(cipherText, sk);
        const kr = HASH512.create().update(msg).update(publicKeyHash).digest();
        const Khat = kr.subarray(0, 32);
        const cipherText2 = KPKE.encrypt(publicKey, msg, kr.subarray(32, 64));
        const isValid = equalBytes(cipherText, cipherText2);
        const Kbar = KDF.create({ dkLen: 32 }).update(z).update(cipherText).digest();
        cleanBytes(msg, cipherText2, !isValid ? Khat : Kbar);
        return isValid ? Khat : Kbar;
      }
    };
  }
  function shakePRF(dkLen, key, nonce2) {
    return shake256.create({ dkLen }).update(key).update(new Uint8Array([nonce2])).digest();
  }
  var opts = {
    HASH256: sha3_256,
    HASH512: sha3_512,
    KDF: shake256,
    XOF: XOF128,
    PRF: shakePRF
  };
  var ml_kem512 = /* @__PURE__ */ createKyber({
    ...opts,
    ...PARAMS[512]
  });
  var ml_kem768 = /* @__PURE__ */ createKyber({
    ...opts,
    ...PARAMS[768]
  });
  var ml_kem1024 = /* @__PURE__ */ createKyber({
    ...opts,
    ...PARAMS[1024]
  });

  // trashmail-addon/ts/e-client.ts
  var HKDF_INFO = new TextEncoder().encode("trashmail-hybrid-kem-v1");
  var PADDING_BUCKETS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576, 2097152, 4194304, 8388608, 16777216];
  var TransportFehler = class extends Error {
    constructor(meldung, ursache) {
      super(meldung);
      this.ursache = ursache;
      this.name = "TransportFehler";
    }
  };
  function zuBase64(bytes) {
    let s = "";
    for (const b of bytes) {
      s += String.fromCharCode(b);
    }
    return btoa(s);
  }
  function ausBase64(text) {
    let t = text.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (t.length % 4 !== 0) {
      t += "=";
    }
    const bin = atob(t);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  function kopie(bytes) {
    const neu = new Uint8Array(new ArrayBuffer(bytes.length));
    neu.set(bytes);
    return neu;
  }
  function gemeinsam(x25519Geteilt, mlKemGeteilt) {
    const zusammen = new Uint8Array(x25519Geteilt.length + mlKemGeteilt.length);
    zusammen.set(x25519Geteilt, 0);
    zusammen.set(mlKemGeteilt, x25519Geteilt.length);
    return hkdf(sha2562, zusammen, void 0, HKDF_INFO, 32);
  }
  function kapseln(x25519Pub, mlKemPub) {
    const ephemer = x25519.utils.randomSecretKey();
    const x25519Geteilt = x25519.getSharedSecret(ephemer, x25519Pub);
    const { cipherText, sharedSecret } = ml_kem1024.encapsulate(mlKemPub);
    return { x25519Ct: x25519.getPublicKey(ephemer), mlKemCt: cipherText, geheim: gemeinsam(x25519Geteilt, sharedSecret) };
  }
  function entkapseln(x25519Ct, mlKemCt, x25519Priv, mlKemPriv) {
    return gemeinsam(x25519.getSharedSecret(x25519Priv, x25519Ct), ml_kem1024.decapsulate(mlKemCt, mlKemPriv));
  }
  function hybridSchluesselpaar() {
    const x25519Priv = x25519.utils.randomSecretKey();
    const saat = crypto.getRandomValues(new Uint8Array(64));
    const ml = ml_kem1024.keygen(saat);
    return { x25519Priv, x25519Pub: x25519.getPublicKey(x25519Priv), mlKemPriv: ml.secretKey, mlKemPub: ml.publicKey };
  }
  async function aesVerschluesseln(geheim, klartext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const schluessel = await crypto.subtle.importKey("raw", kopie(geheim), "AES-GCM", false, ["encrypt"]);
    const roh = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, schluessel, kopie(klartext)));
    const tag = roh.slice(roh.length - 16);
    const daten = roh.slice(0, roh.length - 16);
    const out = new Uint8Array(28 + daten.length);
    out.set(iv, 0);
    out.set(tag, 12);
    out.set(daten, 28);
    return out;
  }
  async function aesEntschluesseln(geheim, paket) {
    if (paket.length < 28) {
      throw new TransportFehler("Antwort zu kurz");
    }
    const iv = paket.slice(0, 12);
    const tag = paket.slice(12, 28);
    const daten = paket.slice(28);
    const zusammen = new Uint8Array(daten.length + 16);
    zusammen.set(daten, 0);
    zusammen.set(tag, daten.length);
    const schluessel = await crypto.subtle.importKey("raw", kopie(geheim), "AES-GCM", false, ["decrypt"]);
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, schluessel, zusammen));
  }
  async function strom(daten, art) {
    const s = art === "gzip-ein" ? new CompressionStream("gzip") : new DecompressionStream("gzip");
    const schreiber = s.writable.getWriter();
    void schreiber.write(kopie(daten));
    void schreiber.close();
    return new Uint8Array(await new Response(s.readable).arrayBuffer());
  }
  async function auspacken(daten) {
    let d = daten;
    if (d.length >= 6 && d[0] === 222 && d[1] === 173 && PADDING_BUCKETS.includes(d.length)) {
      const laenge = ((d[2] ?? 0) << 24 | (d[3] ?? 0) << 16 | (d[4] ?? 0) << 8 | (d[5] ?? 0)) >>> 0;
      if (laenge <= d.length - 6) {
        d = d.slice(6, 6 + laenge);
      }
    }
    if (d.length >= 2 && d[0] === 31 && d[1] === 139) {
      d = await strom(d, "gzip-aus");
    }
    return d;
  }
  var EClient = class {
    constructor(basis, sprache, holen = fetch.bind(globalThis)) {
      this.basis = basis;
      this.sprache = sprache;
      this.holen = holen;
      this.schluessel = [];
      /**
       * Die Server-Schlüssel sind an die PHP-Sitzung gebunden, die sie ausgegeben
       * hat ("Key belongs to different session"). Ohne Cookie erfahren wir die
       * Kennung aus der Antwort von get_encryption_keys und schicken sie danach
       * als X-TrashMail-Session mit (gemessen gegen Dev am 05.11.2026).
       */
      this.sitzung = "";
    }
    async initialisieren(anzahl = 5) {
      let antwort;
      try {
        antwort = await this.holen(`${this.basis}/?api=1&cmd=get_encryption_keys&lang=${encodeURIComponent(this.sprache)}`, {
          method: "POST",
          credentials: "omit",
          headers: this.kopfzeilen(),
          body: JSON.stringify({ count: anzahl })
        });
      } catch (fehler) {
        throw new TransportFehler("Server nicht erreichbar", fehler);
      }
      const json = await antwort.json();
      if (typeof json.session_id === "string" && json.session_id !== "") {
        this.sitzung = json.session_id;
      }
      if (!json.success || !Array.isArray(json.keys) || json.keys.length === 0) {
        throw new TransportFehler("Keine Schl\xFCssel f\xFCr den verschl\xFCsselten Weg");
      }
      this.schluessel.push(...json.keys);
    }
    kopfzeilen() {
      const k = { "Content-Type": "application/json" };
      if (this.sitzung) {
        k["X-TrashMail-Session"] = this.sitzung;
      }
      return k;
    }
    /** Schickt ein Kommando über /e und liefert die entschlüsselte Antwort. */
    async senden(cmd, parameter) {
      if (this.schluessel.length === 0) {
        await this.initialisieren();
      }
      const schluessel = this.schluessel.shift();
      const eigen = hybridSchluesselpaar();
      const klartext = await strom(new TextEncoder().encode(JSON.stringify({ cmd, lang: this.sprache, ...parameter })), "gzip-ein");
      const kapsel = kapseln(ausBase64(schluessel.x25519_pub), ausBase64(schluessel.mlkem_pub));
      const nutzlast = {
        encrypted_payload: zuBase64(await aesVerschluesseln(kapsel.geheim, klartext)),
        key_uuid: schluessel.uuid,
        x25519_ciphertext: zuBase64(kapsel.x25519Ct),
        mlkem_ciphertext: zuBase64(kapsel.mlKemCt),
        response_x25519_pub: zuBase64(eigen.x25519Pub),
        response_mlkem_pub: zuBase64(eigen.mlKemPub)
      };
      let antwort;
      try {
        antwort = await this.holen(`${this.basis}/e`, { method: "POST", credentials: "omit", headers: this.kopfzeilen(), body: JSON.stringify(nutzlast) });
      } catch (fehler) {
        throw new TransportFehler("Server nicht erreichbar", fehler);
      }
      const json = await antwort.json();
      if (typeof json.encrypted_response !== "string" || typeof json.response_x25519_ciphertext !== "string" || typeof json.response_mlkem_ciphertext !== "string") {
        throw new TransportFehler("Antwort war nicht verschl\xFCsselt");
      }
      const geheim = entkapseln(ausBase64(json.response_x25519_ciphertext), ausBase64(json.response_mlkem_ciphertext), eigen.x25519Priv, eigen.mlKemPriv);
      const klar = await auspacken(await aesEntschluesseln(geheim, ausBase64(json.encrypted_response)));
      return JSON.parse(new TextDecoder().decode(klar));
    }
  };

  // trashmail-addon/ts/connected-account.ts
  var api = () => globalThis.browser ?? chrome;
  var origins = /* @__PURE__ */ new Set(["https://mail.aionda.com", "https://dev.mail.aionda.com"]);
  var localKeys = ["connectedAccount", "session_id", "is_opaque_account", "real_emails", "domains", "previous_addresses"];
  function valid(value) {
    const account2 = value;
    return typeof account2?.username === "string" && account2.username.length > 0 && typeof account2.token === "string" && /^addon_[A-Za-z0-9_-]{43}$/.test(account2.token) && typeof account2.baseUrl === "string" && origins.has(account2.baseUrl);
  }
  async function connectedAccount() {
    const { connectedAccount: account2 } = await api().storage.local.get("connectedAccount");
    return valid(account2) ? account2 : void 0;
  }
  function client(account2) {
    return new EClient(account2.baseUrl, (api().i18n.getUILanguage?.() ?? navigator.language).slice(0, 2));
  }
  async function revoke(account2) {
    const response = await client(account2).senden("addon_connect", { action: "revoke", token: account2.token });
    if (!response.success && response.error_code !== 10) {
      throw new Error(api().i18n.getMessage("errorSessionExpired"));
    }
  }
  async function disconnectConnectedAccount() {
    const account2 = await connectedAccount();
    if (!account2) {
      return;
    }
    await revoke(account2);
    if ((await connectedAccount())?.token === account2.token) {
      await api().storage.local.remove(localKeys);
    }
  }
  async function saveConnectedAccount(username, token, data, baseUrl) {
    const account2 = { username, token, baseUrl };
    const strings = (list) => Array.isArray(list) && list.every((item) => typeof item === "string");
    if (!valid(account2) || !strings(data.domains) || !data.domains.length || !strings(data.real_emails)) {
      throw new Error(api().i18n.getMessage("errorSessionExpired"));
    }
    const storage = api().storage;
    const previous = await connectedAccount();
    try {
      await (storage.sync ?? storage.local).remove(["username", "password"]);
      await storage.local.remove(["session_id", "is_opaque_account"]);
      await storage.local.set({
        connectedAccount: account2,
        domains: data.domains,
        real_emails: data.real_emails,
        previous_addresses: {}
      });
    } catch (error) {
      await revoke(account2).catch(() => void 0);
      throw error;
    }
    if (previous && previous.token !== token) {
      await revoke(previous).catch(() => void 0);
    }
  }

  // trashmail-addon/ts/fenster.ts
  function api2() {
    return globalThis.browser ?? chrome;
  }
  function hat(objekt, name) {
    return typeof objekt === "object" && objekt !== null && typeof objekt[name] === "function";
  }
  async function position(wunsch) {
    const { width, height } = wunsch;
    const bezug = wunsch.bezug ?? "zuletzt-fokussiert";
    if (bezug === "bildschirm") {
      if (typeof screen === "undefined") {
        return void 0;
      }
      return { left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) / 2) };
    }
    const fenster = api2().windows;
    const name = bezug === "aktuell" ? "getCurrent" : "getLastFocused";
    if (!hat(fenster, name)) {
      return void 0;
    }
    try {
      const f = bezug === "aktuell" ? await fenster.getCurrent() : await fenster.getLastFocused();
      return {
        left: Math.max(0, Math.round((f.left ?? 0) + ((f.width ?? width) - width) / 2)),
        top: Math.max(0, Math.round((f.top ?? 0) + ((f.height ?? height) - height) / 2))
      };
    } catch {
      return void 0;
    }
  }
  async function seiteOeffnen(url, wunsch) {
    const b = api2();
    if (hat(b.windows, "create")) {
      try {
        const pos = await position(wunsch);
        const fenster = await b.windows.create({
          "url": url,
          "type": "popup",
          "width": wunsch.width,
          "height": wunsch.height,
          ...pos
        });
        return { alsTab: false, windowId: fenster?.id, tabId: fenster?.tabs?.[0]?.id };
      } catch (err) {
        console.warn("[Aionda Mail] Kein eigenes Fenster m\xF6glich, \xF6ffne Tab:", err);
      }
    }
    const tab = await b.tabs.create({ "url": mitTabKennzeichen(url) });
    return { alsTab: true, windowId: tab?.windowId, tabId: tab?.id };
  }
  var TAB_KENNZEICHEN = "aiondaTab";
  function mitTabKennzeichen(url) {
    return `${url}${url.includes("?") ? "&" : "?"}${TAB_KENNZEICHEN}=1`;
  }
  function alsTabGeoeffnet() {
    try {
      return new URLSearchParams(window.location.search).get(TAB_KENNZEICHEN) === "1";
    } catch {
      return false;
    }
  }
  async function eigenesFenster() {
    const fenster = api2().windows;
    if (alsTabGeoeffnet() || !hat(fenster, "getCurrent")) {
      return void 0;
    }
    try {
      const aktuell = await fenster.getCurrent({ "populate": true });
      if (aktuell?.id === void 0 || aktuell.tabs !== void 0 && aktuell.tabs.length > 1) {
        return void 0;
      }
      return aktuell;
    } catch {
      return void 0;
    }
  }
  async function eigeneSeiteSchliessen() {
    const b = api2();
    const fenster = await eigenesFenster();
    if (fenster !== void 0 && hat(b.windows, "remove")) {
      try {
        await b.windows.remove(fenster.id);
        return;
      } catch (err) {
        console.warn("[Aionda Mail] Fenster lie\xDF sich nicht schlie\xDFen:", err);
      }
    }
    if (hat(b.tabs, "getCurrent") && hat(b.tabs, "remove")) {
      try {
        const tab = await b.tabs.getCurrent();
        if (tab?.id !== void 0) {
          await b.tabs.remove(tab.id);
          return;
        }
      } catch (err) {
        console.warn("[Aionda Mail] Tab lie\xDF sich nicht schlie\xDFen:", err);
      }
    }
    window.close();
  }
  async function fensterAnpassen(berechne) {
    const b = api2();
    if (!hat(b.windows, "update")) {
      return false;
    }
    const fenster = await eigenesFenster();
    if (fenster === void 0) {
      return false;
    }
    const neu = berechne(fenster);
    if (neu === void 0) {
      return false;
    }
    try {
      await b.windows.update(fenster.id, neu);
      return true;
    } catch (err) {
      console.log("[Aionda Mail] Fenstergr\xF6\xDFe lie\xDF sich nicht \xE4ndern:", err);
      return false;
    }
  }

  // trashmail-addon/ts/help/ki-hilfe-konstanten.ts
  var SPEICHER_LETZTE_MELDUNG = "ki_letzte_meldung";
  var SPEICHER_VORGABE_FRAGE = "ki_vorgabe_frage";

  // trashmail-addon/ts/help/ki-oeffnen.ts
  var browser = globalThis.browser ?? chrome;
  async function kiHilfeOeffnen(frage, letzteMeldung) {
    if (letzteMeldung !== void 0) {
      await browser.storage.local.set({ [SPEICHER_LETZTE_MELDUNG]: letzteMeldung.slice(0, 300) });
    } else {
      await browser.storage.local.remove(SPEICHER_LETZTE_MELDUNG);
    }
    await browser.storage.local.set({ [SPEICHER_VORGABE_FRAGE]: frage ? frage.slice(0, 600) : "" });
    await seiteOeffnen(browser.runtime.getURL("help/ki-hilfe.html"), { width: 440, height: 660, bezug: "aktuell" });
  }

  // trashmail-addon/ts/public-suffix.ts
  var browserApi = globalThis.browser ?? chrome;
  var resolverPromise = null;
  function nativePublicSuffix() {
    return browserApi?.publicSuffix;
  }
  function nativeResolver(api4) {
    return (url) => {
      const hostname = url.hostname;
      try {
        return api4.getDomain(hostname) ?? hostname;
      } catch {
        return hostname;
      }
    };
  }
  async function fallbackResolver() {
    const response = await fetch(browserApi.runtime.getURL("public_suffix.json"));
    if (!response.ok) {
      throw new Error("Public Suffix List konnte nicht geladen werden");
    }
    const [rules, exceptions] = await response.json();
    const orgDomain = globalThis.org_domain;
    return (url) => orgDomain(url, rules, exceptions);
  }
  function getOrgDomainResolver() {
    if (!resolverPromise) {
      const api4 = nativePublicSuffix();
      resolverPromise = api4 ? Promise.resolve(nativeResolver(api4)) : fallbackResolver().catch((error) => {
        resolverPromise = null;
        throw error;
      });
    }
    return resolverPromise;
  }

  // trashmail-addon/ts/safari.ts
  var api3 = () => globalThis.browser ?? chrome;
  function safariAvailable() {
    const runtime = api3().runtime;
    return typeof runtime.sendNativeMessage === "function" && runtime.getURL("").startsWith("safari-web-extension://") && Boolean(runtime.getManifest().permissions?.includes("nativeMessaging"));
  }
  function account(value) {
    const a = value;
    return typeof a?.name === "string" && typeof a.id === "string" && Boolean(a.id) && (a.host === "mail.aionda.com" || a.host === "dev.mail.aionda.com");
  }
  var message = (key) => api3().i18n.getMessage(key);
  var reasons = {
    token: "safariRejected",
    signedOut: "errorSessionExpired",
    changed: "safariChanged",
    storage: "safariStorage",
    pending: "safariPending",
    invalid: "safariTarget",
    "12": "safariTaken",
    "24": "safariTaken",
    "27": "safariLimit",
    "29": "safariLimit",
    "73": "safariVault",
    "147": "safariTarget"
  };
  async function native(payload) {
    let result;
    try {
      result = await api3().runtime.sendNativeMessage("com.aionda.iOS-MainApp", payload);
    } catch {
      throw new Error(message("safariUnavailable"));
    }
    if (!result || result.error) {
      throw new Error(message(reasons[String(result?.code ?? result?.error)] ?? "safariUnavailable"));
    }
    return result;
  }
  var legacyKeys = [
    "session_id",
    "real_emails",
    "domains",
    "previous_addresses",
    "is_opaque_account",
    "pending_create_address",
    "safariAccount"
  ];
  async function safariChoice() {
    const storage = api3().storage;
    const local = await storage.local.get(["safariAccount", "safariMigrated"]);
    const migrating = local.safariMigrated !== true;
    const old = migrating ? await storage.sync.get(["username", "password"]) : {};
    const valid2 = typeof old.username === "string" && Boolean(old.username) && typeof old.password === "string" && old.password.startsWith("tmpat_");
    const result = await native({ action: "accounts", ...migrating ? {
      manual: local.safariAccount === "manual",
      invalid: !valid2 && Boolean(old.username || old.password),
      ...valid2 ? { username: old.username, pat: old.password } : {}
    } : {} });
    const revision = result.revision;
    const mode = result.mode;
    if (typeof revision !== "string" || !["auto", "manual", "off", "unknown"].includes(String(mode))) {
      throw new Error(message("safariUnavailable"));
    }
    let cleanup = false;
    if (migrating && mode !== "unknown") {
      try {
        const current = await storage.sync.get(["username", "password"]);
        if (current.username === old.username && current.password === old.password) {
          if (old.username || old.password) {
            await storage.sync.remove(["username", "password"]);
          }
          await storage.local.remove(legacyKeys);
          await storage.local.set({ safariMigrated: true });
        } else {
          cleanup = true;
        }
      } catch {
        cleanup = true;
      }
    }
    const selected = Array.isArray(result.accounts) && result.accounts.length === 1 && account(result.accounts[0]) ? { ...result.accounts[0], revision } : void 0;
    return {
      selected,
      revision,
      mode,
      cleanup,
      app: account(result.app) ? result.app : void 0,
      configured: result.configured === true,
      temporary: result.temporary === true,
      rejected: result.rejected === true,
      confirmation: result.confirmation === true,
      pending: typeof result.pending === "string" ? result.pending : void 0
    };
  }
  async function safariAction(state, action, data = {}) {
    const result = await native({
      ...data,
      action,
      revision: state.revision,
      ...state.selected ? { id: state.selected.id } : {},
      ...state.pending ? { pending: state.pending } : {}
    });
    if (["manual", "register", "connect", "disconnect"].includes(action)) {
      await api3().storage.local.set({ safariChanged: Date.now() }).catch(() => void 0);
    }
    return result;
  }

  // trashmail-addon/ts/session-codes.ts
  var ERROR_CODE_NOT_LOGGED_IN = 2;
  var ERROR_CODE_AUTHENTICATION_ERROR = 61;
  var SESSION_REJECTED_CODES = [ERROR_CODE_NOT_LOGGED_IN, ERROR_CODE_AUTHENTICATION_ERROR];
  function isSessionRejected(error) {
    const code = error?.errorCode;
    return typeof code === "number" && SESSION_REJECTED_CODES.includes(code);
  }
  var BACKGROUND_LOGIN_BLOCK_KEY = "background_login_block";
  var BLOCK_AFTER_SERVER_REJECTION_MS = 6 * 60 * 60 * 1e3;
  var BLOCK_AFTER_NETWORK_ERROR_MS = 15 * 60 * 1e3;

  // trashmail-addon/ts/options/connect.ts
  function identifyClient(api4) {
    if (api4.runtime.getURL("").startsWith("moz-extension://")) {
      return "firefox";
    }
    if (api4.runtime.id === "jppphpdfjiggbgnkbbblmhfheinbflnd") {
      return "opera-store";
    }
    return navigator.userAgent.includes("OPR/") ? "opera" : "chrome";
  }
  function base64Url(bytes) {
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function nonce() {
    return base64Url(crypto.getRandomValues(new Uint8Array(32)));
  }
  function launch(api4, client2, url) {
    const options = { url, interactive: true };
    if (client2 === "firefox") {
      return api4.identity.launchWebAuthFlow(options);
    }
    return new Promise((resolve, reject) => {
      api4.identity.launchWebAuthFlow(options, (result) => {
        if (api4.runtime.lastError) {
          reject(new Error("Authorization interrupted"));
        } else {
          resolve(result);
        }
      });
    });
  }
  function callbackCode(result, redirect, state) {
    const callback = new URL(result);
    const params = new URLSearchParams(callback.hash.slice(1));
    callback.hash = "";
    if (callback.href !== redirect || params.get("state") !== state || [...params].length !== 2) {
      throw new Error("Unexpected authorization response");
    }
    if (params.get("error") === "access_denied") {
      return void 0;
    }
    const code = params.get("code");
    if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code)) {
      throw new Error("Invalid authorization code");
    }
    return code;
  }
  async function connectAccount(api4, baseUrl) {
    if (baseUrl !== "https://mail.aionda.com" && baseUrl !== "https://dev.mail.aionda.com") {
      throw new Error("Unexpected server");
    }
    const browser3 = identifyClient(api4);
    const redirect = api4.identity.getRedirectURL?.("connect") ?? `https://${api4.runtime.id}.chromiumapp.org/connect`;
    const state = nonce();
    const verifier = nonce();
    const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const result = await launch(api4, browser3, `${baseUrl}/?cmd=manager#addon-connect=${browser3}.${state}.${challenge}`);
    const code = result && callbackCode(result, redirect, state);
    if (!code) {
      return { status: "cancelled" };
    }
    const language = api4.i18n.getUILanguage?.() || navigator.language;
    const client2 = new EClient(baseUrl, language.slice(0, 2));
    const response = await client2.senden("addon_connect", { action: "exchange", code, state, browser: browser3, verifier });
    const data = response.data;
    if (response.success !== true || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Authorization failed");
    }
    const { username, token } = data;
    if (typeof username !== "string" || !username || typeof token !== "string" || !token) {
      throw new Error("Incomplete authorization");
    }
    return { status: "connected", username, token, data };
  }

  // trashmail-addon/ts/options/welcome.ts
  var browser2 = globalThis.browser ?? chrome;
  function elById(id) {
    const el = document.getElementById(id);
    if (el === null) {
      throw new Error(`Element #${id} not found`);
    }
    return el;
  }
  function changePanel(panel) {
    for (const p of document.querySelectorAll(".panel")) {
      p.style.display = p.id === panel ? "block" : "none";
    }
    fitWindowToContent();
  }
  function fitWindowToContent() {
    setTimeout(() => {
      const wanted = Math.min(document.documentElement.scrollHeight + 90, screen.availHeight || 900);
      fensterAnpassen((currentWindow) => {
        if (currentWindow.height === void 0 || wanted > currentWindow.height) {
          return { height: wanted };
        }
        return void 0;
      }).catch(() => void 0);
    }, 60);
  }
  var regPanelOpenedAt = 0;
  var regInteractions = 0;
  var regTrackingAttached = false;
  function startRegistrationTracking() {
    regPanelOpenedAt = Date.now();
    if (regTrackingAttached) {
      return;
    }
    regTrackingAttached = true;
    const panel = elById("register-panel");
    const bump = () => {
      regInteractions++;
    };
    panel.addEventListener("input", bump);
    panel.addEventListener("pointermove", bump);
    panel.addEventListener("click", bump);
  }
  async function obtainCaptchaSession() {
    const elapsed = Date.now() - regPanelOpenedAt;
    const response = await fetch(`${API_BASE_URL}/?api=1&cmd=game_captcha_validate`, {
      // Keine Webapp-Cookies mitschicken - das Addon arbeitet nur mit session_id.
      credentials: "omit",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        score: 5,
        duration: Math.min(Math.max(elapsed, 3200), 59e3),
        movements: Math.max(regInteractions, 12),
        spam_caught: 0
      })
    });
    const data = await response.json();
    if (!data.success || !data.game_session_id) {
      throw new Error(data.msg || "Captcha validation failed");
    }
    return data.game_session_id;
  }
  function isUsernameValid(name) {
    return name.length >= 3 && name.length <= 30 && /^[a-z0-9.-]+$/.test(name) && !/^[.-]|[.-]$/.test(name) && !/[.-]{2}/.test(name);
  }
  function evaluatePasswordStrength(pw) {
    let score = 0;
    if (pw.length >= 8) {
      score++;
    }
    if (pw.length >= 12) {
      score++;
    }
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) {
      score++;
    }
    if (/[0-9]/.test(pw)) {
      score++;
    }
    if (/[^A-Za-z0-9]/.test(pw)) {
      score++;
    }
    return Math.min(score, 4);
  }
  var PW_STRENGTH_COLORS = ["#ef4444", "#f59e0b", "#eab308", "#22c55e"];
  var PW_STRENGTH_WIDTHS = ["25%", "50%", "75%", "100%"];
  var PW_STRENGTH_LABEL_KEYS = ["registerPwWeak", "registerPwOk", "registerPwGood", "registerPwStrong"];
  function updatePasswordStrengthLive() {
    const passwordInput = elById("register-password");
    const bar = elById("register-pw-strength-bar");
    const label = elById("register-pw-strength-label");
    const pw = passwordInput.value;
    const score = evaluatePasswordStrength(pw);
    const criteria = {
      len8: pw.length >= 8,
      len12: pw.length >= 12,
      case: /[A-Z]/.test(pw) && /[a-z]/.test(pw),
      digit: /[0-9]/.test(pw),
      special: /[^A-Za-z0-9]/.test(pw)
    };
    for (const item of document.querySelectorAll("#register-pw-checklist li")) {
      item.classList.toggle("met", Boolean(criteria[item.dataset["crit"] ?? ""]));
    }
    if (pw.length === 0) {
      bar.style.width = "0%";
      label.textContent = "";
      passwordInput.setCustomValidity("");
      return;
    }
    const idx = Math.max(0, score - 1);
    bar.style.width = PW_STRENGTH_WIDTHS[idx];
    bar.style.background = PW_STRENGTH_COLORS[idx];
    label.textContent = browser2.i18n.getMessage(PW_STRENGTH_LABEL_KEYS[idx]);
    label.style.color = PW_STRENGTH_COLORS[idx];
    passwordInput.setCustomValidity(
      score >= 2 ? "" : browser2.i18n.getMessage("registerPasswordTooWeak")
    );
  }
  function togglePasswordVisibility() {
    const passwordInput = elById("register-password");
    const toggle = elById("register-toggle-pw");
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
  }
  var IDEA_ADJECTIVES = ["sunny", "swift", "lucky", "clever", "quiet", "magic", "cosmic", "golden"];
  var IDEA_ANIMALS = ["fox", "owl", "lion", "wolf", "panda", "otter", "koala", "falcon"];
  function generateUsernameIdea() {
    const adjective = IDEA_ADJECTIVES[Math.floor(Math.random() * IDEA_ADJECTIVES.length)];
    const animal = IDEA_ANIMALS[Math.floor(Math.random() * IDEA_ANIMALS.length)];
    const number = Math.floor(Math.random() * 90) + 10;
    return `${adjective}-${animal}${number}`;
  }
  function renderUsernameIdeas() {
    const ideas = elById("register-username-ideas");
    ideas.textContent = "";
    const prefix = document.createElement("span");
    prefix.className = "suggestion-prefix";
    prefix.textContent = `${browser2.i18n.getMessage("registerUsernameIdeas")} `;
    ideas.appendChild(prefix);
    const seen = /* @__PURE__ */ new Set();
    let guard = 0;
    while (seen.size < 3 && guard++ < 40) {
      const candidate = generateUsernameIdea();
      if (isUsernameValid(candidate)) {
        seen.add(candidate);
      }
    }
    for (const idea of seen) {
      const ideaButton = document.createElement("button");
      ideaButton.type = "button";
      ideaButton.className = "suggestion-btn";
      ideaButton.textContent = idea;
      ideaButton.addEventListener("click", () => {
        const usernameInput = elById("register-username");
        usernameInput.value = idea;
        usernameInput.dispatchEvent(new Event("input", { bubbles: true }));
        usernameInput.focus();
      });
      ideas.appendChild(ideaButton);
    }
    const reroll = document.createElement("button");
    reroll.type = "button";
    reroll.className = "suggestion-btn";
    reroll.textContent = "\u21BB";
    reroll.title = browser2.i18n.getMessage("registerUsernameIdeasMore");
    reroll.addEventListener("click", renderUsernameIdeas);
    ideas.appendChild(reroll);
    ideas.style.display = "block";
  }
  var usernameCheckTimer;
  var usernameCheckSeq = 0;
  function validateUsernameLive() {
    const usernameInput = elById("register-username");
    const hint = elById("register-username-hint");
    const availability = elById("register-username-availability");
    const lowered = usernameInput.value.toLowerCase();
    if (usernameInput.value !== lowered) {
      usernameInput.value = lowered;
    }
    clearTimeout(usernameCheckTimer);
    usernameCheckSeq++;
    availability.style.display = "none";
    elById("register-username-ideas").style.display = lowered === "" ? "block" : "none";
    if (lowered === "" || isUsernameValid(lowered)) {
      hint.classList.remove("invalid");
      usernameInput.setCustomValidity("");
    } else {
      hint.classList.add("invalid");
      usernameInput.setCustomValidity(browser2.i18n.getMessage("registerUsernameRules"));
      return;
    }
    if (lowered.length >= 3) {
      usernameCheckTimer = setTimeout(() => {
        checkUsernameAvailability(lowered);
      }, 350);
    }
  }
  async function checkUsernameAvailability(username) {
    const seq = ++usernameCheckSeq;
    const usernameInput = elById("register-username");
    const availability = elById("register-username-availability");
    try {
      const lang = (browser2.i18n.getUILanguage?.() || navigator.language).slice(0, 2);
      const response = await fetch(`${API_BASE_URL}/?api=1&cmd=check_username_available&lang=${lang}`, {
        // Keine Webapp-Cookies mitschicken - das Addon arbeitet nur mit session_id.
        credentials: "omit",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username })
      });
      const data = await response.json();
      if (seq !== usernameCheckSeq || usernameInput.value !== username) {
        return;
      }
      availability.textContent = "";
      availability.classList.remove("invalid", "ok");
      availability.style.display = "block";
      if (data.available) {
        availability.classList.add("ok");
        availability.textContent = browser2.i18n.getMessage("registerUsernameAvailable");
        usernameInput.setCustomValidity("");
        fitWindowToContent();
        return;
      }
      availability.classList.add("invalid");
      const message2 = document.createElement("span");
      message2.textContent = data.error || browser2.i18n.getMessage("registerUsernameTaken");
      availability.appendChild(message2);
      usernameInput.setCustomValidity(message2.textContent ?? "taken");
      const suggestions = data.suggestions ?? [];
      if (suggestions.length > 0) {
        availability.appendChild(document.createElement("br"));
        const prefix = document.createElement("span");
        prefix.className = "suggestion-prefix";
        prefix.textContent = `${browser2.i18n.getMessage("registerUsernameSuggestion")} `;
        availability.appendChild(prefix);
        for (const suggestion of suggestions) {
          const suggestionButton = document.createElement("button");
          suggestionButton.type = "button";
          suggestionButton.className = "suggestion-btn";
          suggestionButton.textContent = suggestion;
          suggestionButton.addEventListener("click", () => {
            usernameInput.value = suggestion;
            usernameInput.dispatchEvent(new Event("input", { bubbles: true }));
            usernameInput.focus();
          });
          availability.appendChild(suggestionButton);
        }
      }
      fitWindowToContent();
    } catch (e) {
      console.warn("[Aionda Mail] Username availability check failed:", e);
    }
  }
  var confirmState;
  async function registerSafari(client2, username, password, email) {
    const state = await safariChoice();
    if (state.configured) {
      throw new Error(message("safariWait"));
    }
    const error = elById("register-error");
    const submit = elById("btn-register");
    const cancel = elById("btn-register-cancel");
    const progress = elById("progress-register");
    const finish = async () => {
      const current = await safariChoice();
      if (current.revision !== state.revision || current.configured) {
        throw new Error(message("safariChanged"));
      }
      const login2 = await client2.passwordOpaqueLogin(username, password);
      if (!login2.session_id) {
        throw new Error(message("safariUnavailable"));
      }
      const token = await client2.createAccessTokenOpaque(String(login2.session_id), getBrowserName());
      await safariAction(state, "register", {
        username,
        pat: token,
        email,
        dev: new URL(API_BASE_URL).hostname === "dev.mail.aionda.com"
      });
      const fresh = await safariChoice();
      if (!fresh.temporary || !fresh.confirmation || fresh.selected?.name !== username) {
        throw new Error(message("safariChanged"));
      }
      progress.style.display = "none";
      await safariConfirm(fresh, true, email);
    };
    try {
      const captcha = await obtainCaptchaSession();
      const now = await safariChoice();
      if (now.revision !== state.revision || now.configured) {
        throw new Error(message("safariChanged"));
      }
      await client2.registerAccountV2(username, password, captcha);
      await finish();
    } catch (reason) {
      progress.style.display = "none";
      cancel.disabled = false;
      error.textContent = reason instanceof Error ? reason.message : message("safariUnavailable");
      error.style.display = "block";
      const recover = document.createElement("button");
      recover.type = "button";
      recover.textContent = message("safariRecover");
      recover.onclick = async () => {
        recover.disabled = true;
        try {
          await finish();
        } catch (err) {
          error.textContent = err instanceof Error ? err.message : message("safariUnavailable");
          submit.disabled = false;
        }
      };
      error.append(document.createElement("br"), recover);
    }
  }
  async function safariConfirm(state, add = false, email = "") {
    confirmState = state;
    changePanel("confirm-panel");
    const error = elById("confirm-error");
    const check = async () => {
      if (document.hidden || confirmState !== state) {
        return;
      }
      try {
        const result = await safariAction(state, "confirm");
        if (result.confirmed) {
          if (confirmPollTimer) {
            clearInterval(confirmPollTimer);
          }
          elById("confirm-status-text").textContent = message("confirmDone");
          setTimeout(() => void eigeneSeiteSchliessen(), 1200);
        }
      } catch {
        error.textContent = message("safariUnavailable");
        error.style.display = "block";
      }
    };
    if (add) {
      try {
        await safariAction(state, "addEmail");
        elById("confirm-sent-to").textContent = browser2.i18n.getMessage("confirmSentTo", email);
        startResendCooldown(300);
      } catch {
        error.textContent = message("safariTarget");
        error.style.display = "block";
      }
    }
    confirmPollTimer = setInterval(() => void check(), 5e3);
    await check();
  }
  function register(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    if (evaluatePasswordStrength(String(form.get("password"))) < 2) {
      const passwordInput = elById("register-password");
      passwordInput.setCustomValidity(browser2.i18n.getMessage("registerPasswordTooWeak"));
      passwordInput.reportValidity();
      return;
    }
    const registerError = elById("register-error");
    if (typeof addonOpaqueClient === "undefined") {
      registerError.textContent = "OPAQUE client not loaded. Please reload.";
      registerError.style.display = "block";
      return;
    }
    const opaqueClient = addonOpaqueClient;
    const registerButton = elById("btn-register");
    const cancelButton = elById("btn-register-cancel");
    const progress = elById("progress-register");
    registerButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    registerError.style.display = "none";
    const username = String(form.get("username")).toLowerCase().trim();
    const password = String(form.get("password"));
    const realEmail = String(form.get("email")).trim();
    if (safariAvailable()) {
      void registerSafari(opaqueClient, username, password, realEmail).catch((err) => {
        registerError.textContent = err.message;
        registerError.style.display = "block";
        progress.style.display = "none";
        cancelButton.disabled = false;
      });
      return;
    }
    obtainCaptchaSession().then((gameSessionId) => {
      return opaqueClient.registerAccountV2(username, password, gameSessionId);
    }).then(() => {
      return browser2.storage.local.set({ "previous_addresses": {} });
    }).then(() => {
      return opaqueClient.passwordOpaqueLogin(username, password);
    }).then((loginDetails) => {
      return storeOpaqueLogin(opaqueClient, username, loginDetails);
    }).then((loginDetails) => {
      return callAPI({
        "cmd": "add_real_email",
        "session_id": loginDetails["session_id"],
        "email": realEmail
      }).then(() => {
        return Promise.all([
          browser2.storage.local.set({ "real_emails": [realEmail] }),
          (browser2.storage.sync ?? browser2.storage.local).set({ "default_email": realEmail })
        ]);
      }).then(() => loginDetails);
    }).then((loginDetails) => {
      progress.style.display = "none";
      showConfirmationPanel(realEmail, String(loginDetails["session_id"]));
    }).catch((error) => {
      registerError.textContent = error.message || String(error);
      registerError.style.display = "block";
      progress.style.display = "none";
      cancelButton.disabled = false;
      registerButton.disabled = false;
    });
  }
  var confirmPollTimer;
  var confirmEmail = "";
  async function currentSessionId() {
    const local = await browser2.storage.local.get(["session_id"]);
    return local.session_id ?? "";
  }
  async function reAuthWithPat() {
    const sync = await (browser2.storage.sync ?? browser2.storage.local).get(["username", "password"]);
    if (!sync.username || !sync.password) {
      throw new Error("re-auth unavailable");
    }
    const login2 = await loginWithStoredPat(sync.username, sync.password);
    const sessionId = String(login2["session_id"] ?? "");
    await browser2.storage.local.set({ "session_id": sessionId });
    return sessionId;
  }
  var reauthGescheitert = false;
  async function callWithReauth(cmd, extraParams = {}) {
    const sessionId = await currentSessionId();
    try {
      return await callAPI({ "cmd": cmd, "session_id": sessionId, ...extraParams });
    } catch (error) {
      if (!isSessionRejected(error) || reauthGescheitert) {
        throw error;
      }
      try {
        const fresh = await reAuthWithPat();
        return await callAPI({ "cmd": cmd, "session_id": fresh, ...extraParams });
      } catch (retryError) {
        reauthGescheitert = true;
        throw retryError;
      }
    }
  }
  var resendCooldownTimer;
  function startResendCooldown(seconds) {
    const resendButton = elById("btn-confirm-resend");
    if (resendCooldownTimer) {
      clearInterval(resendCooldownTimer);
    }
    let remaining = Math.max(0, Math.floor(seconds));
    const tick = () => {
      if (remaining <= 0) {
        if (resendCooldownTimer) {
          clearInterval(resendCooldownTimer);
        }
        resendButton.disabled = false;
        resendButton.textContent = browser2.i18n.getMessage("confirmResend");
        return;
      }
      resendButton.disabled = true;
      if (remaining >= 60) {
        const mmss = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
        resendButton.textContent = browser2.i18n.getMessage("confirmResendInMinutes", mmss);
      } else {
        resendButton.textContent = browser2.i18n.getMessage("confirmResendInSeconds", String(remaining));
      }
      remaining--;
    };
    tick();
    resendCooldownTimer = setInterval(tick, 1e3);
  }
  function showConfirmationPanel(email, _sessionId) {
    confirmEmail = email;
    changePanel("confirm-panel");
    elById("confirm-sent-to").textContent = browser2.i18n.getMessage("confirmSentTo", email);
    startResendCooldown(300);
    const poll = async () => {
      try {
        const result = await callWithReauth("list_real_emails");
        const data = result["data"] ?? result;
        const entries = data["real_emails_detailed"] ?? [];
        const entry = entries.find((item) => String(item.email).toLowerCase() === email.toLowerCase());
        if (entry?.confirmed) {
          if (confirmPollTimer) {
            clearInterval(confirmPollTimer);
          }
          const confirmedList = data["real_email_list"] ?? [email];
          await browser2.storage.local.set({ "real_emails": confirmedList });
          elById("confirm-status").classList.add("done");
          elById("confirm-status-text").textContent = browser2.i18n.getMessage("confirmDone");
          setTimeout(() => {
            currentSessionId().then((sid) => loadDEAAndClose(sid));
          }, 1500);
        }
      } catch (e) {
        console.warn("[Aionda Mail] Confirmation poll failed:", e);
      }
    };
    poll();
    confirmPollTimer = setInterval(poll, 3e3);
  }
  elById("btn-confirm-resend").addEventListener("click", () => {
    const resendButton = elById("btn-confirm-resend");
    if (resendButton.disabled) {
      return;
    }
    const confirmError = elById("confirm-error");
    confirmError.style.display = "none";
    if (safariAvailable()) {
      if (!confirmState) {
        return;
      }
      resendButton.disabled = true;
      void safariAction(confirmState, "resend").then(() => {
        elById("confirm-status-text").textContent = message("confirmResent");
        startResendCooldown(300);
      }).catch(() => {
        resendButton.disabled = false;
        confirmError.textContent = message("safariUnavailable");
        confirmError.style.display = "block";
      });
      return;
    }
    callWithReauth("resend_confirmation_email", { "email": confirmEmail }).then(() => {
      elById("confirm-status-text").textContent = browser2.i18n.getMessage("confirmResent");
      startResendCooldown(300);
    }).catch((error) => {
      const remaining = error.remainingSeconds;
      if (typeof remaining === "number" && remaining > 0) {
        startResendCooldown(remaining);
      } else {
        confirmError.textContent = error.message || String(error);
        confirmError.style.display = "block";
      }
    });
  });
  elById("btn-confirm-skip").addEventListener("click", () => {
    if (confirmPollTimer) {
      clearInterval(confirmPollTimer);
    }
    if (safariAvailable()) {
      void eigeneSeiteSchliessen();
      return;
    }
    currentSessionId().then((sessionId) => {
      loadDEAAndClose(sessionId);
    });
  });
  function getBrowserName() {
    if (typeof navigator !== "undefined" && navigator.userAgent) {
      if (navigator.userAgent.includes("Firefox")) {
        return "Firefox Add-On";
      }
      if (navigator.userAgent.includes("Edge")) {
        return "Edge Add-On";
      }
      if (navigator.userAgent.includes("OPR/")) {
        return "Opera Add-On";
      }
      if (navigator.userAgent.includes("Chrome")) {
        return "Chrome Add-On";
      }
      if (navigator.userAgent.includes("Safari")) {
        return "Safari Add-On";
      }
    }
    return "Browser Add-On";
  }
  function classicLogin(username, password) {
    return callAPI({
      "cmd": "login",
      "fe-login-user": username,
      "fe-login-pass": password
    });
  }
  async function storeOpaqueLogin(client2, username, login2) {
    if (!login2.session_id) {
      throw new Error(message("errorSessionExpired"));
    }
    const token = await client2.createAccessTokenOpaque(login2.session_id, getBrowserName());
    return storeLogin(username, login2, token);
  }
  async function storeLogin(username, login2, existingToken) {
    if (!login2.session_id) {
      throw new Error(message("errorSessionExpired"));
    }
    const token = existingToken ?? await createAccessToken(login2.session_id, getBrowserName());
    if (typeof token !== "string" || !isPAT(token)) {
      throw new Error(message("connectFailed"));
    }
    await disconnectConnectedAccount();
    const domains = login2.domain_name_list || [];
    await Promise.all([
      browser2.storage.local.set({
        domains: Array.isArray(domains) ? domains : Object.keys(domains),
        real_emails: Object.keys(login2.real_email_list || {}),
        session_id: login2.session_id,
        is_opaque_account: existingToken !== void 0
      }),
      browser2.storage.local.remove(BACKGROUND_LOGIN_BLOCK_KEY),
      (browser2.storage.sync ?? browser2.storage.local).set({ username, password: token })
    ]);
    return login2;
  }
  function loadDEAAndClose(sessionId) {
    const data = {
      "cmd": "read_dea",
      "session_id": sessionId
    };
    return Promise.all([callAPI(data), getOrgDomainResolver()]).then((values) => {
      const addresses = values[0];
      const orgDomain = values[1];
      const currentPrevAddresses = {};
      for (const address of addresses) {
        if (address["website"]) {
          let domainUrl;
          try {
            domainUrl = new URL(address["website"]);
          } catch (e) {
            if (e instanceof TypeError) {
              continue;
            }
            throw e;
          }
          const domain = orgDomain(domainUrl);
          const email = [
            `${String(address["disposable_name"])}@${String(address["disposable_domain"])}`,
            address["website"]
          ];
          if (domain in currentPrevAddresses) {
            currentPrevAddresses[domain].push(email);
          } else {
            currentPrevAddresses[domain] = [email];
          }
        }
      }
      return browser2.storage.local.set({ "previous_addresses": currentPrevAddresses }).then(() => {
        return browser2.runtime.sendMessage({ "action": "auth_completed" }).catch(() => void 0);
      }).then(() => {
        return eigeneSeiteSchliessen();
      });
    });
  }
  function login(e) {
    e.preventDefault();
    if (safariAvailable()) {
      void browser2.runtime.openOptionsPage();
      return;
    }
    const loginButton = elById("btn-login");
    const cancelButton = elById("btn-login-cancel");
    const progress = elById("progress-login");
    const loginError = elById("login-error");
    loginButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    loginError.style.display = "none";
    const kiKnopf = document.getElementById("login-ki-fragen");
    if (kiKnopf) {
      kiKnopf.style.display = "none";
    }
    const form = new FormData(e.target);
    const username = form.get("username");
    const password = form.get("password");
    const isPatToken = isPAT(password);
    if (isPatToken) {
      console.log("[Aionda Mail] PAT detected, routing by account type...");
      loginWithStoredPat(username, password).then((loginDetails) => {
        return storeLogin(username, loginDetails, password);
      }).then((loginDetails) => {
        return loadDEAAndClose(loginDetails["session_id"]);
      }).catch((error) => {
        showLoginError(error, loginError, progress, cancelButton, loginButton);
      });
      return;
    }
    console.log("[Aionda Mail] Checking authentication method...");
    checkAuthMethodAndLogin(username, password, loginButton, cancelButton, progress, loginError);
  }
  var INVALID_CREDENTIALS_ERROR_CODES = [3, 61];
  function showLoginError(error, loginError, progress, cancelButton, loginButton) {
    const errorCode = error.errorCode;
    let message2 = error.message || String(error);
    if (typeof errorCode === "number" && INVALID_CREDENTIALS_ERROR_CODES.includes(errorCode)) {
      message2 = browser2.i18n.getMessage("loginInvalidCredentials") || message2;
    }
    loginError.textContent = message2;
    loginError.style.display = "block";
    progress.style.display = "none";
    cancelButton.disabled = false;
    loginButton.disabled = false;
    kiKnopfFuerMeldung(message2);
  }
  function kiKnopfFuerMeldung(meldung) {
    const knopf = document.getElementById("login-ki-fragen");
    if (!knopf) {
      return;
    }
    knopf.style.display = "inline-block";
    knopf.onclick = () => {
      void kiHilfeOeffnen(browser2.i18n.getMessage("kiAnmeldeFehlerFrage", [meldung]) || meldung, meldung);
    };
  }
  function checkAuthMethodAndLogin(username, password, loginButton, cancelButton, progress, loginError) {
    let opaqueCheckPromise;
    if (typeof addonOpaqueClient !== "undefined") {
      opaqueCheckPromise = addonOpaqueClient.checkOpaqueEnabled(username);
    } else {
      opaqueCheckPromise = Promise.resolve({ opaque_enabled: false, srp_enabled: false });
    }
    opaqueCheckPromise.then((authMethods) => {
      if (authMethods.opaque_enabled) {
        console.log("[Aionda Mail] OPAQUE account - logging in and creating PAT automatically");
        loginWithOpaquePassword(username, password, loginButton, cancelButton, progress, loginError);
        return;
      }
      if (typeof addonSrpClient === "undefined") {
        console.log("[Aionda Mail] SRP client not available, using classic login");
        performClassicLoginWithMigration(username, password, loginButton, cancelButton, progress, loginError);
        return;
      }
      return addonSrpClient.checkSrpEnabled(username).then((result) => {
        if (result && result.success !== false && result.srp_enabled) {
          console.log("[Aionda Mail] Using SRP (Zero-Knowledge) authentication");
          return addonSrpClient.login(username, password).then((loginDetails) => {
            if (loginDetails.requires_2fa) {
              show2FAInput(username, password);
              throw { handled: true };
            }
            return storeLogin(username, loginDetails);
          }).then((loginDetails) => {
            return loadDEAAndClose(loginDetails["session_id"]);
          });
        } else {
          console.log("[Aionda Mail] Using classic login");
          return performClassicLoginWithMigrationAsync(username, password);
        }
      });
    }).catch((error) => {
      if (error.handled) {
        return;
      }
      if (error.requires_2fa) {
        show2FAInput(username, password);
        return;
      }
      if (error.message && (error.message.includes("opaque_check") || error.message.includes("srp_check") || error.message.includes("fetch"))) {
        console.warn("[Aionda Mail] Auth check failed, falling back to classic login:", error.message);
        performClassicLoginWithMigrationAsync(username, password).catch((fallbackError) => {
          showLoginError(fallbackError, loginError, progress, cancelButton, loginButton);
        });
        return;
      }
      showLoginError(error, loginError, progress, cancelButton, loginButton);
    });
  }
  function loginWithOpaquePassword(username, password, loginButton, cancelButton, progress, loginError) {
    if (typeof addonOpaqueClient === "undefined") {
      showLoginError(new Error("OPAQUE client not loaded. Please reload."), loginError, progress, cancelButton, loginButton);
      return;
    }
    const opaqueClient = addonOpaqueClient;
    const nachAnmeldung = (anmeldung) => storeOpaqueLogin(opaqueClient, username, anmeldung).then((loginDetails) => loadDEAAndClose(loginDetails["session_id"]));
    opaqueClient.passwordOpaqueLogin(username, password).then(nachAnmeldung).catch((error) => {
      if (error.requires_2fa) {
        const pending = typeof error.pendingSessionId === "string" ? error.pendingSessionId : "";
        if (pending) {
          show2FAInput(username, password, pending);
          return;
        }
        opaqueClient.passwordOpaqueLogin(username, password, { establishBrowserSession: true }).then(nachAnmeldung).catch((zweiter) => {
          if (zweiter.requires_2fa) {
            show2FAInput(username, password, "");
            return;
          }
          showLoginError(zweiter, loginError, progress, cancelButton, loginButton);
        });
        return;
      }
      showLoginError(error, loginError, progress, cancelButton, loginButton);
    });
  }
  function performClassicLoginWithMigrationAsync(username, password) {
    return classicLogin(username, password).then((loginDetails) => {
      if (loginDetails.requires_2fa) {
        show2FAInput(username, password);
        throw { handled: true };
      }
      if (loginDetails.migrate_to_srp && typeof addonSrpClient !== "undefined") {
        console.log("[Aionda Mail] Server supports SRP, migrating account...");
        addonSrpClient.migrateToSrp(username, password).then(() => {
          console.log("[Aionda Mail] SRP migration successful");
        }).catch((err) => {
          console.warn("[Aionda Mail] SRP migration failed (non-fatal):", err.message || err);
        });
      }
      return storeLogin(username, loginDetails);
    }).then((loginDetails) => {
      return loadDEAAndClose(loginDetails["session_id"]);
    });
  }
  function performClassicLoginWithMigration(username, password, loginButton, cancelButton, progress, loginError) {
    classicLogin(username, password).then((loginDetails) => {
      return storeLogin(username, loginDetails);
    }).then((loginDetails) => {
      return loadDEAAndClose(loginDetails["session_id"]);
    }).catch((error) => {
      if (error.requires_2fa) {
        show2FAInput(username, password);
        return;
      }
      loginError.textContent = error.message || String(error);
      loginError.style.display = "block";
      progress.style.display = "none";
      cancelButton.disabled = false;
      loginButton.disabled = false;
      kiKnopfFuerMeldung(error.message || String(error));
    });
  }
  var pending2faSessionId = "";
  function finish2faLogin(username) {
    let pat = "";
    return addonOpaqueClient.createAccessTokenOpaque(pending2faSessionId, getBrowserName()).then((token) => {
      pat = token;
      return addonOpaqueClient.patOpaqueLogin(username, token);
    }).then((loginDetails) => storeLogin(username, loginDetails, pat)).then((loginDetails) => loadDEAAndClose(loginDetails["session_id"]));
  }
  function submit2fa(username, recoveryMode) {
    const input = elById("twofa-code");
    const trust = elById("twofa-trust");
    const submitButton = elById("twofa-submit");
    const progress = elById("twofa-progress");
    const errorBox = elById("twofa-error");
    const code = input.value.trim();
    errorBox.style.display = "none";
    const invalid = recoveryMode ? code.length === 0 : !/^\d{6}$/.test(code);
    if (invalid) {
      errorBox.textContent = browser2.i18n.getMessage("error2FAInvalidCode");
      errorBox.style.display = "block";
      return;
    }
    submitButton.disabled = true;
    progress.style.display = "inline-block";
    const verify = recoveryMode ? addonOpaqueClient.useRecoveryCode(code, pending2faSessionId) : addonOpaqueClient.verifyTotpLogin(code, trust.checked, pending2faSessionId);
    verify.then((ergebnis) => {
      pending2faSessionId = typeof ergebnis?.session_id === "string" ? ergebnis.session_id : "";
      return finish2faLogin(username);
    }).catch((error) => {
      progress.style.display = "none";
      submitButton.disabled = false;
      errorBox.textContent = error.message || String(error);
      errorBox.style.display = "block";
      input.select();
    });
  }
  function show2FAInput(username, _password, pendingSessionId = "") {
    pending2faSessionId = pendingSessionId;
    const loginProgress = document.getElementById("progress-login");
    if (loginProgress) {
      loginProgress.style.display = "none";
    }
    if (typeof addonOpaqueClient === "undefined") {
      browser2.tabs.create({ url: `${API_BASE_URL}/?cmd=manager` });
      return;
    }
    let panel = document.getElementById("twofa-panel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "twofa-panel";
      panel.className = "panel";
      panel.innerHTML = `
            <h1>${browser2.i18n.getMessage("title2FA")}</h1>
            <p class="hint" id="twofa-info">${browser2.i18n.getMessage("info2FA")}</p>
            <div>
                <input type="text" id="twofa-code" inputmode="numeric" autocomplete="one-time-code"
                       maxlength="19" placeholder="${browser2.i18n.getMessage("twofaCodePlaceholder")}">
            </div>
            <div id="twofa-trust-row">
                <input type="checkbox" id="twofa-trust">
                <label for="twofa-trust">${browser2.i18n.getMessage("twofaTrustDevice")}</label>
            </div>
            <p class="error" id="twofa-error" style="display:none"></p>
            <div class="buttons">
                <span id="twofa-progress" class="confirm-spinner" style="display:none"></span>
                <button type="button" id="twofa-submit" class="btn-primary">${browser2.i18n.getMessage("buttonLogin")}</button>
            </div>
            <p class="field-hint"><a href="#" id="twofa-recovery-toggle">${browser2.i18n.getMessage("twofaUseRecovery")}</a></p>
            <p class="field-hint"><a href="#" id="twofa-website">${browser2.i18n.getMessage("twofaWebsiteFallback")}</a></p>
        `;
      const loginPanel = elById("login-panel");
      loginPanel.parentNode.insertBefore(panel, loginPanel.nextSibling);
    }
    let recoveryMode = false;
    const info = elById("twofa-info");
    const input = elById("twofa-code");
    const trustRow = elById("twofa-trust-row");
    const toggle = elById("twofa-recovery-toggle");
    const errorBox = elById("twofa-error");
    const applyMode = () => {
      info.textContent = browser2.i18n.getMessage(recoveryMode ? "twofaRecoveryInfo" : "info2FA");
      input.placeholder = browser2.i18n.getMessage(recoveryMode ? "twofaRecoveryPlaceholder" : "twofaCodePlaceholder");
      input.setAttribute("inputmode", recoveryMode ? "text" : "numeric");
      trustRow.style.display = recoveryMode || pending2faSessionId !== "" ? "none" : "flex";
      toggle.textContent = browser2.i18n.getMessage(recoveryMode ? "twofaUseAuthenticator" : "twofaUseRecovery");
      input.value = "";
      errorBox.style.display = "none";
      input.focus();
    };
    elById("twofa-submit").onclick = () => submit2fa(username, recoveryMode);
    input.onkeydown = (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        submit2fa(username, recoveryMode);
      }
    };
    toggle.onclick = (ev) => {
      ev.preventDefault();
      recoveryMode = !recoveryMode;
      applyMode();
    };
    elById("twofa-website").onclick = (ev) => {
      ev.preventDefault();
      browser2.tabs.create({ url: `${API_BASE_URL}/?cmd=manager` });
    };
    changePanel("twofa-panel");
    applyMode();
  }
  function resetPassword(e) {
    e.preventDefault();
    const resetButton = elById("btn-reset-password");
    const cancelButton = elById("btn-lost-cancel");
    const progress = elById("progress-lost");
    const lostError = elById("lost-error");
    resetButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    lostError.style.display = "none";
    const form = new FormData(e.target);
    const data = {
      "cmd": "reset_password",
      "username": form.get("username"),
      "email": form.get("email")
    };
    callAPI(data).then(() => {
      lostError.className = "success";
      lostError.innerHTML = browser2.i18n.getMessage(
        "lostPasswordSuccess",
        form.get("email")
      );
      lostError.style.display = "block";
      progress.remove();
      cancelButton.remove();
      resetButton.remove();
    }).catch((error) => {
      lostError.textContent = String(error);
      lostError.style.display = "block";
      progress.style.display = "none";
      cancelButton.disabled = false;
      resetButton.disabled = false;
    });
  }
  elById("btn-show-register").onclick = function() {
    changePanel("register-panel");
    startRegistrationTracking();
    if (elById("register-username").value === "") {
      renderUsernameIdeas();
    }
  };
  elById("btn-show-login").onclick = function() {
    changePanel("login-panel");
  };
  elById("btn-register-cancel").onclick = function() {
    changePanel("welcome-panel");
  };
  elById("btn-login-cancel").onclick = function() {
    changePanel("welcome-panel");
  };
  elById("lost-password").onclick = function() {
    changePanel("lost-password-panel");
  };
  elById("btn-lost-cancel").onclick = function() {
    changePanel("login-panel");
  };
  elById("form-login").addEventListener("submit", login);
  elById("form-register").addEventListener("submit", register);
  elById("register-username").addEventListener("input", validateUsernameLive);
  elById("register-password").addEventListener("input", updatePasswordStrengthLive);
  elById("register-toggle-pw").addEventListener("click", togglePasswordVisibility);
  elById("form-lost").addEventListener("submit", resetPassword);
  if (safariAvailable()) {
    elById("btn-show-login").onclick = () => {
      void browser2.runtime.openOptionsPage();
    };
    elById("btn-register-cancel").onclick = () => {
      void eigeneSeiteSchliessen();
    };
    const registerBtn = elById("btn-show-register");
    registerBtn.disabled = true;
    void safariChoice().then(async (state) => {
      if (location.hash === "#confirm" && state.confirmation) {
        await safariConfirm(state);
        return;
      }
      if (state.configured) {
        registerBtn.style.display = "none";
        return;
      }
      if (state.mode === "manual") {
        const warning = document.createElement("p");
        warning.textContent = message("safariReplace");
        elById("btn-register").before(warning);
      }
      registerBtn.disabled = false;
      if (location.hash === "#register") {
        registerBtn.click();
      }
    }).catch(() => {
      registerBtn.textContent = message("safariUnavailable");
    });
  } else if (typeof browser2.identity?.launchWebAuthFlow === "function") {
    const panel = elById("welcome-panel");
    const button = elById("btn-connect");
    const status = elById("connect-status");
    const info = panel.querySelector("p[data-i18n]");
    info.dataset.i18n = "connectInfo";
    button.hidden = false;
    button.onclick = async () => {
      if (button.disabled) {
        return;
      }
      const actions = panel.querySelectorAll("button");
      actions.forEach((action) => {
        action.disabled = true;
      });
      status.textContent = message("connectWaiting");
      try {
        const baseUrl = await getApiBaseUrl();
        const result = await connectAccount(browser2, baseUrl);
        if (result.status === "cancelled") {
          status.textContent = message("connectCancelled");
          return;
        }
        if (await getApiBaseUrl() !== baseUrl) {
          throw new Error("Server changed");
        }
        await saveConnectedAccount(result.username, result.token, result.data, baseUrl);
        status.textContent = message("connectSuccess");
        await browser2.runtime.sendMessage({ action: "auth_completed" }).catch(() => void 0);
        await eigeneSeiteSchliessen().catch(() => void 0);
      } catch {
        status.textContent = message("connectFailed");
      } finally {
        actions.forEach((action) => {
          action.disabled = false;
        });
        fitWindowToContent();
      }
    };
  }
})();
/*! Bundled license information:

@noble/hashes/utils.js:
@noble/hashes/esm/utils.js:
@noble/hashes/utils.js:
  (*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) *)

@noble/curves/utils.js:
@noble/curves/abstract/modular.js:
@noble/curves/abstract/curve.js:
@noble/curves/abstract/montgomery.js:
@noble/curves/ed25519.js:
  (*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) *)

@noble/post-quantum/utils.js:
@noble/post-quantum/_crystals.js:
@noble/post-quantum/ml-kem.js:
  (*! noble-post-quantum - MIT License (c) 2024 Paul Miller (paulmillr.com) *)
*/
