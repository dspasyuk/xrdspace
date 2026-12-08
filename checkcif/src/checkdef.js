// checkcif — check.def parser.
//
// check.def is the data-driven definition of the checkCIF/PLATON test suite:
// one "stanza" per test, consisting of a criteria line and a message template.
//
// Criteria line layout (whitespace-separated fields):
//   [0] test number        e.g. "_002"
//   [1..3] crit_1..3       numeric thresholds (compared right-to-left)
//   [4] type               ALERT type 1..5
//   [5] scope              A = All, I = IUCr-only, O = Obsolete
//   [6..9] flags           four 0/1 issue-category counters
//                         (missing-exp-info / exp-data / struct-model / unresolved)
//
// The message template follows the criteria line and may contain placeholders:
//   $I integer value   $F real value   $A/$B atom labels
//   $X calculated bond/angle/torsion   $Y reported bond/angle/torsion
//
// This module parses check.def into an array of TestDef objects and provides
// lookup by test number.
//
// Browser-safe: this module has NO node: imports. It parses a string. File
// loading is the caller's responsibility (see src/node-load.js for Node, or
// bundle/fetch the file in the browser).

const CRIT_RE = /^_(\d{3})\b/;

/** Parse a single criteria-line field token as a number (or keep string). */
function numOrStr(tok) {
    if (tok === undefined) return 0;
    const t = String(tok).trim();
    if (t === '' || t === '.' || t === '?') return 0;
    const n = Number(t);
    return Number.isFinite(n) ? n : t;
}

/**
 * Parse check.def text into an array of TestDef.
 * TestDef = { id, num, crit:[c1,c2,c3], type, scope, flags:[4], message,
 *             explanation, messageLines:[] }
 */
export function parseCheckDef(text) {
    const lines = text.split(/\r\n|\r|\n/);
    const tests = [];
    let cur = null;

    const flush = () => {
        if (cur) { tests.push(cur); cur = null; }
    };

    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const t = raw.replace(/^\s+/, '');
        if (t === '') continue;

        const m = t.match(CRIT_RE);
        if (m) {
            flush();
            const fields = t.trim().split(/\s+/);
            const id = '_' + m[1];
            cur = {
                id,
                num: parseInt(m[1], 10),
                crit: [numOrStr(fields[1]), numOrStr(fields[2]), numOrStr(fields[3])],
                type: numOrStr(fields[4]),
                scope: (fields[5] || 'A').trim(),
                flags: [numOrStr(fields[6]), numOrStr(fields[7]), numOrStr(fields[8]), numOrStr(fields[9])],
                messageLines: [],
            };
            continue;
        }

        if (cur) {
            // message / note line(s) belonging to the current test
            cur.messageLines.push(raw.replace(/\s+$/, ''));
        }
        // lines before the first test (header comments) are ignored
    }
    flush();

    // Build the primary message template: the first non-empty message line.
    // The indented paragraph that follows (up to the '#' separator line) is the
    // test's explanation text — what checkCIF shows when an alert fires.
    for (const t of tests) {
        const lines = t.messageLines;
        const first = lines.findIndex(l => l.trim() !== '');
        t.message = first >= 0 ? lines[first].trim() : '';
        const expl = [];
        for (let i = first + 1; i < lines.length; i++) {
            const l = lines[i];
            if (l.trim().startsWith('#')) break;   // '#====' separator / next-test comment
            if (l.trim() !== '') expl.push(l.trim());
        }
        t.explanation = expl.join(' ');
    }
    return tests;
}

/**
 * Index test defs by numeric id for fast lookup.
 * Returns Map<number, TestDef>.
 */
export function indexTests(tests) {
    const map = new Map();
    for (const t of tests) map.set(t.num, t);
    return map;
}
