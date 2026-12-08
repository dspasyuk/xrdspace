// checkcif — self-contained HTML report with click-to-expand explanations.
//
// Same content as the text report (summary page + alerts + results summary),
// but rendered as a single HTML file:
//
//   - the summary page becomes an HTML table (label / Calculated / Reported);
//   - every ALERT is a <details> element: clicking the alert line expands the
//     check.def explanation text for that test (no JavaScript required — the
//     browser's native <details>/<summary> does the toggling);
//   - the results summary (ALERT_Level / ALERT_Type counts, % Satisfied) is
//     rendered as small tables.
//
// The explanation text comes from the check.def test definitions (the
// indented paragraph under each test's message line); see checkdef.js.
//
// Browser-safe: no node: imports.

import { summaryRows, ALEVEL, ATYPE, CATEGORIES } from './report.js';

/** HTML-escape a value for safe interpolation into markup. */
function esc(v) {
    if (v === null || v === undefined) return '';
    return String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const LEVEL_CLASS = { A: 'lvl-a', B: 'lvl-b', C: 'lvl-c', G: 'lvl-g' };

const CSS = `
:root { color-scheme: light dark; }
body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 60rem;
       padding: 0 1rem; line-height: 1.45; }
h1 { font-size: 1.4rem; border-bottom: 2px solid #888; padding-bottom: .3rem; }
h2 { font-size: 1.1rem; margin-top: 2rem; }
table.summary { border-collapse: collapse; font-family: ui-monospace, monospace;
                font-size: .85rem; width: 100%; }
table.summary td, table.summary th { padding: .1rem .6rem .1rem 0; text-align: left;
                vertical-align: top; white-space: pre; }
table.summary tr.hdr td { padding-top: .5rem; font-weight: 600; }
table.summary tr.plain td { padding-top: .35rem; }
table.counts { border-collapse: collapse; font-size: .9rem; margin: .5rem 0 1rem; }
table.counts td, table.counts th { padding: .15rem .8rem .15rem 0; text-align: left; }
.alerts-line { font-family: ui-monospace, monospace; }
details.alert { border: 1px solid #9994; border-radius: 4px; margin: .3rem 0;
                padding: .3rem .6rem; }
details.alert summary { cursor: pointer; }
details.alert summary::marker { color: #888; }
.badge { display: inline-block; min-width: 1.2em; text-align: center; font-weight: 700;
         border-radius: 3px; padding: 0 .3em; margin-right: .45em; color: #fff; }
.lvl-a .badge { background: #c0392b; }
.lvl-b .badge { background: #d35400; }
.lvl-c .badge { background: #b7950b; }
.lvl-g .badge { background: #2874a6; }
.tid { font-family: ui-monospace, monospace; font-weight: 600; margin-right: .45em; }
.atype { color: #888; font-size: .85em; margin-right: .45em; }
.expl { margin: .5rem 0 .2rem; padding: .5rem .7rem; background: #8881;
        border-left: 3px solid #8886; border-radius: 0 3px 3px 0;
        font-size: .92rem; white-space: pre-wrap; }
.expl.none { color: #888; font-style: italic; }
`;

/** Render one summary row as an HTML <tr>. */
function summaryRowHtml(row) {
    if (row.kind === 'plain') {
        return `<tr class="plain"><td colspan="3">${esc(row.fields.join('  '))}</td></tr>`;
    }
    if (row.kind === 'header') {
        const rest = row.fields.slice(1).join('  ');
        return `<tr class="hdr"><td>${esc(row.fields[0])}</td><td colspan="2">${esc(rest)}</td></tr>`;
    }
    const [label, calc, rep] = row.fields;
    // The 'Calculated / Reported' header row becomes <th>.
    if (calc === 'Calculated' && rep === 'Reported') {
        return `<tr><th></th><th>Calculated</th><th>Reported</th></tr>`;
    }
    return `<tr><td>${esc(label)}</td><td>${esc(calc)}</td><td>${esc(rep)}</td></tr>`;
}

/** Render one alert as a <details> element with its check.def explanation. */
function alertHtml(a, testDefs) {
    const def = (a.num != null && testDefs) ? testDefs.get(a.num) : null;
    const expl = def && def.explanation ? def.explanation : null;
    const cls = LEVEL_CLASS[a.level] || '';
    const tid = a.id ? String(a.id).replace(/^_/, 'PLAT') : (a.num != null ? `PLAT${String(a.num).padStart(3, '0')}` : '');
    const body = expl
        ? `<p class="expl">${esc(expl)}</p>`
        : `<p class="expl none">No explanation text available for this test.</p>`;
    return `<details class="alert ${cls}">` +
        `<summary><span class="badge">${esc(a.level)}</span>` +
        `<span class="tid">${esc(tid)}</span>` +
        `<span class="atype">type ${esc(a.type)}</span>` +
        `${esc(a.msg)}</summary>` +
        body +
        `</details>`;
}

/**
 * Render the complete checkCIF/PLATON-style report as a self-contained HTML
 * document (inline CSS, no JavaScript — alert explanations expand via native
 * <details>/<summary>).
 * @param {object} opts
 * @param {object} opts.model    StructureModel
 * @param {object} opts.alerts   AlertList
 * @param {object} [opts.engine] ValidationEngine (for the test defs + % Satisfied)
 * @param {Map<number, object>} [opts.testDefs] test number -> TestDef (defaults to engine.testDefs)
 * @param {string} [opts.title]
 * @param {string} [opts.fileName]
 */
export function renderHtmlReport({ model, alerts, engine, testDefs, title = 'checkCIF validation report', fileName }) {
    const defs = testDefs || (engine && engine.testDefs) || null;
    const counts = alerts.countByLevel();
    const out = [];

    out.push('<!DOCTYPE html>');
    out.push('<html lang="en">');
    out.push('<head>');
    out.push('<meta charset="utf-8">');
    out.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
    out.push(`<title>${esc(title)}</title>`);
    out.push(`<style>${CSS}</style>`);
    out.push('</head>');
    out.push('<body>');
    out.push(`<h1>${esc(title)}</h1>`);
    if (fileName) out.push(`<p>${esc(fileName)}</p>`);

    // --- Summary page ---
    if (model) {
        out.push('<table class="summary">');
        for (const row of summaryRows({ model, fileName })) {
            out.push(summaryRowHtml(row));
        }
        out.push('</table>');
    }

    // --- Alerts, grouped by level; click to expand the explanation ---
    out.push(`<h2>ALERTS: <span class="alerts-line">A=${counts.A}&nbsp; B=${counts.B}&nbsp; C=${counts.C}&nbsp; G=${counts.G}&nbsp; (total ${alerts.length})</span></h2>`);
    out.push('<p>Click an alert to expand its explanation.</p>');
    let curLevel = null;
    for (const a of alerts.sorted()) {
        if (a.level !== curLevel) {
            curLevel = a.level;
            const desc = ALEVEL[{ A: 0, B: 1, C: 2, G: 3 }[a.level]] || `LEVEL ${a.level}`;
            out.push(`<h2>LEVEL ${esc(a.level)}</h2>`);
            out.push(`<p>${esc(desc)}</p>`);
        }
        out.push(alertHtml(a, defs));
    }

    // --- Results summary ---
    out.push('<h2>ALERT_Level and ALERT_Type Summary</h2>');
    out.push('<table class="counts">');
    const levelOrder = ['A', 'B', 'C', 'G'];
    for (let i = 0; i < 4; i++) {
        const n = counts[levelOrder[i]] || 0;
        if (n > 0) out.push(`<tr><td>${n}</td><td>ALERT_Level_${esc(ALEVEL[i])}</td></tr>`);
    }
    const typeCounts = [0, 0, 0, 0, 0];
    for (const a of alerts.alerts) {
        if (a.type >= 1 && a.type <= 5) typeCounts[a.type - 1]++;
    }
    for (let i = 0; i < 5; i++) {
        if (typeCounts[i] > 0) {
            out.push(`<tr><td>${typeCounts[i]}</td><td>ALERT_Type_${i + 1} ${esc(ATYPE[i])}</td></tr>`);
        }
    }
    out.push('</table>');

    // Per-category "% Satisfied" (computed over the implemented tests only).
    if (engine && engine.testDefs) {
        const implementedNums = engine.implementations
            ? [...engine.implementations.keys()]
            : [...engine.testDefs.keys()];
        out.push('<table class="counts">');
        for (let cat = 0; cat < 4; cat++) {
            let total = 0;
            for (const num of implementedNums) {
                const def = engine.testDefs.get(num);
                if (def && def.flags && def.flags[cat] === 1) total++;
            }
            let issues = 0;
            for (const a of alerts.alerts) {
                const def = a.num != null ? engine.testDefs.get(a.num) : null;
                if (def && def.flags && def.flags[cat] === 1) issues++;
            }
            const pct = total > 0 ? Math.round(100 * (total - issues) / total) : 100;
            out.push(`<tr><td>${issues}</td><td>${esc(CATEGORIES[cat])} (Out of ${total} Tests)</td><td>${pct} % Satisfied</td></tr>`);
        }
        out.push('</table>');
    }

    out.push('</body>');
    out.push('</html>');
    return out.join('\n');
}
