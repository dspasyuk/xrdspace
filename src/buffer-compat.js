// Copyright (c) 2026 Denis Spasyuk. MIT License.
// buffer-compat — a tiny Buffer-compatible shim so xrdspace's binary writers
// (mtz.js) work in BOTH Node and a plain browser, with no dependencies and no
// bundler polyfill.
//
// In Node we simply use the real global Buffer. In a browser (where `Buffer` is
// undefined) we provide a Uint8Array-based implementation of the small subset of
// the Buffer API that xrdspace uses: alloc, concat, from, and the
// write{Int32,UInt32,BigUInt64,Float,Double}LE instance methods plus latin1
// `write`. Indexed byte access (buf[i] = n) and `.length` come for free from
// Uint8Array.
//
// This is a deliberate, minimal workaround — not a full Buffer polyfill.

class MiniBuffer extends Uint8Array {
    constructor(len) {
        super(len); // zero-filled Uint8Array of `len` bytes
    }

    _dv() {
        return new DataView(this.buffer, this.byteOffset, this.byteLength);
    }

    // latin1/binary write: one byte per character code. Returns bytes written.
    write(str, offset = 0) {
        const n = str.length;
        for (let i = 0; i < n; i++) this[offset + i] = str.charCodeAt(i) & 0xff;
        return offset + n;
    }

    writeInt32LE(value, offset) { this._dv().setInt32(offset, value, true); return offset + 4; }
    writeUInt32LE(value, offset) { this._dv().setUint32(offset, value >>> 0, true); return offset + 4; }
    writeFloatLE(value, offset) { this._dv().setFloat32(offset, value, true); return offset + 4; }
    writeDoubleLE(value, offset) { this._dv().setFloat64(offset, value, true); return offset + 8; }
    writeBigUInt64LE(value, offset) {
        this._dv().setBigUint64(offset, typeof value === 'bigint' ? value : BigInt(value), true);
        return offset + 8;
    }
    writeBigInt64LE(value, offset) {
        this._dv().setBigInt64(offset, typeof value === 'bigint' ? value : BigInt(value), true);
        return offset + 8;
    }

    // Node Buffer-compatible statics used by xrdspace.
    static alloc(len) { return new MiniBuffer(len); }

    static concat(list) {
        let total = 0;
        for (let i = 0; i < list.length; i++) total += list[i].length;
        const out = new MiniBuffer(total);
        let off = 0;
        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            out.set(b, off);
            off += b.length;
        }
        return out;
    }

    static from(value, encodingOrOffset) {
        if (typeof value === 'number') return new MiniBuffer(value);
        if (Array.isArray(value)) {
            const b = new MiniBuffer(value.length);
            for (let i = 0; i < value.length; i++) b[i] = value[i] & 0xff;
            return b;
        }
        if (value instanceof Uint8Array) return new MiniBuffer(value);
        if (value instanceof ArrayBuffer) return new MiniBuffer(new Uint8Array(value));
        const str = String(value);
        const b = new MiniBuffer(str.length);
        for (let i = 0; i < str.length; i++) b[i] = str.charCodeAt(i) & 0xff;
        return b;
    }

    static isBuffer(v) { return v instanceof MiniBuffer; }
    static byteLength(str) { return String(str).length; }
}

// Use the real Buffer when it exists (Node); otherwise the shim (browser).
export const BufferCompat = (typeof globalThis.Buffer !== 'undefined') ? globalThis.Buffer : MiniBuffer;
export { MiniBuffer };
export default BufferCompat;
