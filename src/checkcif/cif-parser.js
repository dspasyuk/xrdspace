// checkcif — CIF parser (browser + Node safe, zero dependencies).
//
// Parses a Crystallographic Information File (CIF) into a structured object.
// Handles the constructs found in real SHELXL / publication CIFs:
//   - key '_tag value' pairs
//   - loop_ structures (tag block + token data block)
//   - single/double quoted strings (quotes escaped by doubling)
//   - multi-line semicolon text fields (';' in column 1 opens/closes)
//   - '#' comments (to end of line, unless inside quotes)
//   - numeric values with standard-uncertainty parentheses, e.g. 1.2345(6)
//   - '.' (undefined) and '?' (unknown) placeholders
//
// The parser is tolerant: it never throws on malformed input but records
// problems in result.errors, mirroring PLATON's need to cope with arbitrary
// files.

// Sentinel for CIF undefined/unknown placeholders.
export const CIF_UNDEFINED = Symbol('cif-undefined');

function looksNumeric(tok) {
    return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(tok);
}

// Convert a CIF token to a JS value.
function coerce(tok) {
    if (tok === '.' || tok === '?') return CIF_UNDEFINED;
    if (looksNumeric(tok)) {
        const n = Number(tok);
        if (Number.isFinite(n)) return n;
    }
    return tok;
}

class CifParser {
    constructor(text) {
        this.lines = text.split(/\r\n|\r|\n/);
        this.errors = [];
        this.blocks = [];
        this.current = null;
    }

    parse() {
        let i = 0;
        const L = this.lines;
        while (i < L.length) {
            const raw = L[i];
            const t = raw.replace(/^\s+/, '');
            i++;
            if (t === '') continue;
            if (t.startsWith('#')) continue;

            if (/^data_/i.test(t)) {
                this._newBlock(t.slice(5).trim());
                continue;
            }
            if (/^loop_/i.test(t)) {
                if (!this.current) this._newBlock(null);
                i = this._parseLoop(L, i - 1); // returns next index to process
                continue;
            }
            if (t.startsWith('_')) {
                if (!this.current) this._newBlock(null);
                i = this._parseKeyValue(L, i - 1); // returns next index to process
                continue;
            }
            // Stray line (should not happen in a well-formed CIF).
            this.errors.push({ line: i, message: 'unrecognized line', text: t.slice(0, 60) });
        }
        if (this.blocks.length === 0) this._newBlock(null);
        return { blocks: this.blocks, errors: this.errors };
    }

    _newBlock(name) {
        this.current = {
            name: name || null,
            values: Object.create(null),
            raw: Object.create(null),
            order: [],
            loops: [],
        };
        this.blocks.push(this.current);
    }

    _setTag(tag, value, rawTok) {
        const b = this.current;
        if (!(tag in b.values)) b.order.push(tag);
        b.values[tag] = value;
        b.raw[tag] = rawTok;
    }

    // Find index of an unquoted '#' comment char, or -1.
    _commentIndex(s) {
        let inS = false, inD = false;
        for (let k = 0; k < s.length; k++) {
            const c = s[k];
            if (c === "'" && !inD) inS = !inS;
            else if (c === '"' && !inS) inD = !inD;
            else if (c === '#' && !inS && !inD) return k;
        }
        return -1;
    }

    // Tokenize one physical line into CIF tokens (quote-aware). Returns array.
    _tokenizeLine(line) {
        const toks = [];
        let cur = '';
        let have = false;
        let inS = false, inD = false;
        for (let k = 0; k < line.length; k++) {
            const c = line[k];
            if (c === "'" && !inD) { inS = !inS; have = true; continue; }
            if (c === '"' && !inS) { inD = !inD; have = true; continue; }
            if (!inS && !inD && (c === ' ' || c === '\t')) {
                if (have) { toks.push(cur); cur = ''; have = false; }
                continue;
            }
            cur += c;
            have = true;
        }
        if (have) toks.push(cur);
        return toks;
    }

    // Read a semicolon text field. Positioned at the line index of the OPENING
    // ';' (column 1). Returns { value, nextIndex } where nextIndex is the line
    // after the closing ';'.
    _readSemicolonField(lines, openIdx) {
        const parts = [];
        let i = openIdx + 1; // skip opening ';' line
        while (i < lines.length) {
            const ln = lines[i];
            if (ln.startsWith(';')) { i++; break; } // closing ';' in column 1
            parts.push(ln);
            i++;
        }
        return { value: parts.join('\n'), nextIndex: i };
    }

    // Parse a key-value pair starting at line index of the '_tag' line.
    // Returns the next line index to process.
    _parseKeyValue(lines, tagLineIdx) {
        const t = lines[tagLineIdx].replace(/^\s+/, '');
        const sp = t.indexOf(' ');
        let tag, rest;
        if (sp === -1) { tag = t; rest = ''; }
        else { tag = t.slice(0, sp); rest = t.slice(sp + 1); }
        tag = tag.trim();

        // Strip an inline comment from the "rest" portion (quote-aware).
        const ci = this._commentIndex(rest);
        if (ci !== -1) rest = rest.slice(0, ci);
        rest = rest.replace(/^\s+/, '');

        let value, rawTok, nextIdx;
        if (rest.startsWith(';')) {
            // semicolon text field begins on THIS line (after the ';') — but the
            // ';' is the first char of rest, and the field content starts next line.
            const r = this._readSemicolonField(lines, tagLineIdx);
            value = r.value;
            rawTok = value;
            nextIdx = r.nextIndex;
        } else if (rest === '') {
            // value on following line(s)
            let j = tagLineIdx + 1;
            const parts = [];
            while (j < lines.length) {
                const ln = lines[j].replace(/^\s+/, '');
                if (ln === '') { j++; continue; }
                if (ln.startsWith('#')) { j++; continue; }
                if (ln.startsWith('_') || /^loop_/i.test(ln) || /^data_/i.test(ln)) break;
                if (ln.startsWith(';')) {
                    const r = this._readSemicolonField(lines, j);
                    parts.push(r.value);
                    j = r.nextIndex;
                    break;
                }
                parts.push(ln.replace(/\s+#.*$/, ''));
                j++;
                break; // single-line value
            }
            const joined = parts.join(' ').trim();
            value = this._valueFromToken(joined);
            rawTok = joined;
            nextIdx = j;
        } else {
            value = this._valueFromToken(rest.trim());
            rawTok = rest.trim();
            nextIdx = tagLineIdx + 1;
        }
        this._setTag(tag, value, rawTok);
        return nextIdx;
    }

    _valueFromToken(tok) {
        tok = tok.trim();
        if (tok === '') return CIF_UNDEFINED;
        // A quoted string?
        if ((tok.startsWith("'") && tok.endsWith("'") && tok.length >= 2) ||
            (tok.startsWith('"') && tok.endsWith('"') && tok.length >= 2)) {
            return tok.slice(1, -1);
        }
        return coerce(tok);
    }

    // Parse a loop_ starting at line index of the 'loop_' line.
    // Returns the next line index to process.
    _parseLoop(lines, loopLineIdx) {
        const tags = [];
        let i = loopLineIdx + 1;
        // tag block: lines starting with '_' (may hold one or more tags each)
        while (i < lines.length) {
            const t = lines[i].replace(/^\s+/, '');
            if (t === '' || t.startsWith('#')) { i++; continue; }
            if (t.startsWith('_')) {
                const ci = this._commentIndex(t);
                const line = ci === -1 ? t : t.slice(0, ci);
                for (const tok of this._tokenizeLine(line)) {
                    if (tok.startsWith('_')) tags.push(tok);
                }
                i++;
                continue;
            }
            break; // first data line
        }
        const ncol = tags.length;
        // data block: gather tokens (quote/semicolon aware) until a structural line
        const allTokens = [];
        while (i < lines.length) {
            const raw = lines[i];
            const t = raw.replace(/^\s+/, '');
            if (/^loop_/i.test(t) || /^data_/i.test(t)) break;
            if (t.startsWith('_') && /^_[A-Za-z]/.test(t)) break; // next tag block
            i++;
            if (t === '' || t.startsWith('#')) continue;
            if (t.startsWith(';')) {
                const r = this._readSemicolonField(lines, i - 1);
                allTokens.push(r.value);
                i = r.nextIndex;
                continue;
            }
            const toks = this._tokenizeLine(t);
            for (const tok of toks) allTokens.push(tok);
        }
        // chunk tokens into rows of ncol — plain loops, preallocated rows
        // (no slice/map: avoids an intermediate array per row on large loops).
        const rows = [];
        if (ncol > 0) {
            const n = allTokens.length;
            for (let k = 0; k < n; k += ncol) {
                const len = (k + ncol <= n) ? ncol : (n - k);
                const row = new Array(len);
                for (let c = 0; c < len; c++) {
                    row[c] = this._valueFromToken(allTokens[k + c]);
                }
                rows.push(row);
            }
        }
        this.current.loops.push({ tags, rows });
        return i;
    }
}

/**
 * Parse CIF text. Returns { blocks, errors }.
 * Each block: { name, values:{tag:value}, raw:{tag:string}, order:[tag], loops:[{tags,rows}] }
 */
export function parseCif(text) {
    return new CifParser(text).parse();
}

/**
 * Parse and return the first data block with a lowercased-tag convenience map.
 */
export function parseCifBlock(text) {
    const { blocks, errors } = parseCif(text);
    const block = blocks[0] || { name: null, values: {}, raw: {}, order: [], loops: [] };
    const lower = Object.create(null);
    const lowerRaw = Object.create(null);
    for (const k of block.order) {
        lower[k.toLowerCase()] = block.values[k];
        lowerRaw[k.toLowerCase()] = block.raw[k];
    }
    return { block, lower, lowerRaw, errors };
}

export { CifParser };
