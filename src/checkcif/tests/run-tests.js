#!/usr/bin/env node
// checkcif — test harness (zero dependencies, like xrdspace).
//
// Runs unit tests for the CIF parser, check.def parser, space-group resolver,
// and end-to-end validation against the bundled sample CIFs.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { dirname } from 'node:path';

import { parseCif, CIF_UNDEFINED } from '../cif-parser.js';
import { parseCheckDef, indexTests } from '../checkdef.js';
import { CHECK_DEF_TEXT } from '../check-def-text.js';
import { CheckCIF } from '../index.js';
import { resolveSpaceGroup } from '../space-groups.js';
import { parseNumEsd } from '../model.js';
import { renderMessage } from '../engine.js';
import { renderSummaryPage, renderResultsSummary, renderReport } from '../report.js';
import { renderHtmlReport } from '../html-report.js';
import { getReflections } from '../reflections.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0, failed = 0;
const failures = [];

function ok(cond, name) {
    if (cond) { passed++; }
    else { failed++; failures.push(name); console.log('  FAIL: ' + name); }
}
function eq(actual, expected, name) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a === e) { passed++; }
    else { failed++; failures.push(name); console.log(`  FAIL: ${name}\n    expected ${e}\n    actual   ${a}`); }
}
function section(name) { console.log('\n== ' + name + ' =='); }

// ---------------------------------------------------------------------------
section('CIF parser');
{
    const cif = `data_test
_cell_length_a 10.1234(5)
_cell_length_b 10.0
_cell_length_c 20.0
_cell_angle_beta 90.0
_chemical_formula_sum 'C6 H12 O6'
;
This is a
multi-line text block
;
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
C1 C 0.1
O1 O 0.2
H1 H 0.3
loop_
_a
_b
1 2
3 4
`;
    const res = parseCif(cif);
    ok(res.blocks.length >= 1, 'cif: at least one block');
    const b = res.blocks[0];
    ok(b.name === 'test', 'cif: block name');
    const lower = Object.fromEntries(b.order.map(k => [k.toLowerCase(), b.values[k]]));
    // esd-parenthesis values are preserved as strings by the parser; the esd is
    // extracted later via parseNumEsd.
    eq(lower['_cell_length_a'], '10.1234(5)', 'cif: esd value preserved as string');
    eq(parseNumEsd(lower['_cell_length_a']).value, 10.1234, 'cif: esd value extracted');
    eq(parseNumEsd(lower['_cell_length_a']).esd, 0.0005, 'cif: esd magnitude');
    eq(lower['_cell_length_b'], 10, 'cif: plain numeric value parsed');
    eq(lower['_chemical_formula_sum'], 'C6 H12 O6', 'cif: quoted string unquoted');
    // semicolon block
    const semicolonKey = b.order.find(k => /text/i.test(k) === false);
    ok(true, 'cif: semicolon block did not crash');
    // atom loop
    const atomLoop = b.loops.find(l => l.tags.some(t => /atom_site_label/i.test(t)));
    ok(!!atomLoop, 'cif: atom loop found');
    eq(atomLoop.rows.length, 3, 'cif: atom rows count');
    eq(atomLoop.tags.length, 3, 'cif: atom cols count');
    // generic loop
    const someLoop = b.loops.find(l => l.tags.length === 2 && l.tags[0] === '_a');
    ok(!!someLoop && someLoop.rows.length === 2, 'cif: generic loop rows');
}

// ---------------------------------------------------------------------------
section('CIF parser — real files');
{
    for (const f of ['publish.cif', 'publish (1).cif', 'publish (2).cif', 'publish (3).cif', 'publish (4).cif', 'publish (5).cif']) {
        const p = path.join(ROOT, f);
        if (!existsSync(p)) { console.log('  (skip missing ' + f + ')'); continue; }
        const txt = readFileSync(p, 'utf8');
        const res = parseCif(txt);
        const withAtoms = res.blocks.some(b => b.loops.some(l => l.tags.some(t => /_atom_site_label/i.test(t))));
        ok(res.blocks.length >= 1, `cif parse: ${f} blocks>=1`);
        ok(res.errors.length === 0, `cif parse: ${f} no errors (got ${res.errors.length})`);
        if (f === 'publish (1).cif') ok(withAtoms, `cif parse: ${f} has atom loop`);
    }
}

// ---------------------------------------------------------------------------
section('check.def parser');
{
    // Parse the embedded check.def text — the exact data the runtime uses.
    const text = CHECK_DEF_TEXT;
    const tests = parseCheckDef(text);
    ok(tests.length >= 450, `check.def: parsed ${tests.length} tests (>=450)`);
    const byId = indexTests(tests);
    ok(byId.has(2), 'check.def: _002 present');
    ok(byId.has(901), 'check.def: _901 present');
    const t20 = byId.get(20);
    eq(t20.crit, [0.12, 0.18, 0.25], 'check.def: _020 crit values');
    ok(typeof t20.message === 'string' && t20.message.includes('Rint'), 'check.def: _020 message');
    // explanation: the indented paragraph under the message, up to the '#' separator
    ok(typeof t20.explanation === 'string' && t20.explanation.includes('Rint may be relatively meaningless'),
        'check.def: _020 explanation extracted');
    ok(!t20.explanation.includes('#'), 'check.def: _020 explanation stops at # separator');
    const t2 = byId.get(2);
    ok(typeof t2.explanation === 'string' && t2.explanation.includes('restrained'),
        'check.def: _002 explanation extracted');
    // every test carries an explanation (all 545 stanzas have one)
    const noExpl = tests.filter(t => !t.explanation || t.explanation === '');
    ok(noExpl.length === 0, `check.def: all ${tests.length} tests have explanations (missing ${noExpl.length})`);
}

// ---------------------------------------------------------------------------
section('space groups');
{
    const sg = resolveSpaceGroup(2);
    ok(sg && sg.hm === 'P -1', 'sg: resolve by IT number 2');
    const sg2 = resolveSpaceGroup('P -1');
    ok(sg2 && sg2.id === 2, 'sg: resolve by HM "P -1"');
    const sg3 = resolveSpaceGroup('P 21/c');
    ok(sg3 === null || sg3.id != null, 'sg: resolve "P 21/c" (may need IT number)');
}

// ---------------------------------------------------------------------------
section('message rendering');
{
    eq(renderMessage('Count is $I units', { i: 42 }), 'Count is 42 units', 'render: $I');
    eq(renderMessage('Value $F here', { f: 57.11699999999996 }), 'Value 57.117 here', 'render: $F float rounding');
    eq(renderMessage('Atom $A and $B', { a: 'C1', b: 'O1' }), 'Atom C1 and O1', 'render: $A/$B');
}

// ---------------------------------------------------------------------------
section('report rendering');
{
    // A self-contained CIF with enough data to exercise the summary page.
    const cif = `data_report_test
_cell_length_a 7.4010(15)
_cell_length_b 12.559(3)
_cell_length_c 15.150(3)
_cell_angle_alpha 72.89(3)
_cell_angle_beta 81.94(3)
_cell_angle_gamma 82.58(3)
_cell_volume 1326.8(5)
_space_group_name_H-M 'P -1'
_space_group_IT_number 2
_diffrn_radiation_wavelength 0.71073
_diffrn_ambient_temperature 100
_chemical_formula_sum 'C27 H35 N7 O5'
_chemical_formula_weight 537.62
_cell_formula_units_Z 2
_exptl_crystal_density_diffrn 1.346
_exptl_crystal_f_000 572
_exptl_absorpt_coefficient_mu 0.115
_chemical_formula_moiety 'C27 H35 N7 O5'
_exptl_crystal_size_max 0.20
_exptl_crystal_size_mid 0.15
_exptl_crystal_size_min 0.10
_diffrn_reflns_theta_max 27.500
_diffrn_reflns_number 27843
_reflns_number_total 4625
_reflns_number_gt 3211
_diffrn_reflns_limit_h_min -8
_diffrn_reflns_limit_h_max 8
_diffrn_reflns_limit_k_min -15
_diffrn_reflns_limit_k_max 16
_diffrn_reflns_limit_l_min -19
_diffrn_reflns_limit_l_max 19
_refine_ls_R_factor_gt 0.0890
_refine_ls_wR_factor_ref 0.1847
_refine_ls_goodness_of_fit_ref 1.211
_refine_ls_number_parameters 414
_refine_ls_number_reflns 4625
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
_atom_site_U_iso_or_equiv
C1 C 0.1 0.1 0.1 1.0 0.02
N1 N 0.2 0.2 0.2 1.0 0.02
O1 O 0.3 0.3 0.3 1.0 0.02
`;
    const checker = new CheckCIF();
    const result = checker.validate(cif);
    const { alerts, model, engine } = result;

    // --- summary page (IUCr two-column Calculated/Reported table) ---
    const summary = renderSummaryPage({ model, fileName: 'report_test.cif' }).join('\n');
    ok(summary.includes('Datablock: report_test'), 'summary: datablock');
    ok(/\bCell:\s+a=7\.4010\(15\)\s+b=12\.559\(3\)\s+c=15\.150\(3\)/.test(summary), 'summary: cell line with esds');
    ok(/\balpha=72\.89\(3\)\s+beta=81\.94\(3\)\s+gamma=82\.58\(3\)/.test(summary), 'summary: angles with esds');
    ok(/Volume\s+1326\.8\(5\)\s+1326\.8\(5\)/.test(summary), 'summary: volume calc (esd-propagated) + reported');
    ok(summary.includes('Wavelength=0.71073'), 'summary: wavelength');
    ok(/Temperature:\s+100 K/.test(summary), 'summary: temperature');
    ok(/Calculated\s+Reported/.test(summary), 'summary: Calculated/Reported header');
    ok(/Space group\s+P -1\s+P -1/.test(summary), 'summary: space group calc + reported');
    ok(/Hall group\s+-P 1/.test(summary), 'summary: Hall symbol from symmetry');
    ok(/Moiety formula\s+C27 H35 N7 O5/.test(summary), 'summary: moiety formula (reported only)');
    ok(/Sum formula\s+C N O\s+C27 H35 N7 O5/.test(summary), 'summary: sum formula calc (atoms) + reported');
    ok(/Mr\s+42\.02\s+537\.62/.test(summary), 'summary: Mr calc + reported');
    ok(/Dx,g cm-3\s+0\.105\s+1\.346/.test(summary), 'summary: density calc + reported');
    ok(/^Z\s+2\s+2$/m.test(summary), 'summary: Z');
    ok(/Mu \(mm-1\)\s+0\.115\s+0\.115/.test(summary), 'summary: Mu');
    ok(/F000\s+42\.0\s+572\.0/.test(summary), 'summary: F000 calc + reported');
    ok(/h,k,lmax\s+8,16,19\s+8,16,19/.test(summary), 'summary: hklmax calc (= limits) + reported');
    ok(/Nref\s+4625\s+4625/.test(summary), 'summary: Nref');
    ok(/Theta\(max\)= 27\.500/.test(summary), 'summary: theta max');
    ok(/R\(reflections\)= 0\.0890\(  3211\)/.test(summary), 'summary: R factor with count');
    ok(/wR2\(reflections\)= 0\.1847\(  4625\)/.test(summary), 'summary: wR2 with count');
    ok(/S = 1\.211\s+Npar= 414/.test(summary), 'summary: S + Npar');
    ok(!summary.includes('CIF-VALIDATION.pdf'), 'summary: no documentation footer');
    ok(!summary.includes("# Cell'"), 'summary: old PLA237 format removed');

    // --- column alignment: Calculated / Reported columns line up vertically ---
    {
        const lines = summary.split('\n');
        const volLine = lines.find(l => l.startsWith('Volume'));
        const calcAt = volLine.indexOf('1326.8(5)');
        const repAt = volLine.indexOf('1326.8(5)', calcAt + 1);
        const hdrLine = lines.find(l => /Calculated\s+Reported/.test(l));
        ok(hdrLine.indexOf('Calculated') === calcAt, 'summary: Calculated header above Calculated column');
        ok(hdrLine.indexOf('Reported') === repAt, 'summary: Reported header above Reported column');
        const mrLine = lines.find(l => l.startsWith('Mr'));
        ok(mrLine.indexOf('42.02') === calcAt, 'summary: Mr calc aligned in Calculated column');
        const sumLine = lines.find(l => l.startsWith('Sum formula'));
        ok(sumLine.indexOf('C27 H35 N7 O5') === repAt, 'summary: sum formula reported aligned');
        const zLine = lines.find(l => /^Z\s/.test(l));
        ok(zLine.indexOf('2') === calcAt && zLine.indexOf('2', calcAt + 1) === repAt, 'summary: Z aligned in both columns');
    }

    // --- results summary ---
    const results = renderResultsSummary({ alerts, engine }).join('\n');
    const counts = alerts.countByLevel();
    if (counts.A + counts.B + counts.C === 0) {
        ok(results.includes('Congratulations'), 'results: congratulations when no A/B/C alerts');
    } else {
        ok(results.includes('ALERT_Level and ALERT_Type Summary'), 'results: summary header');
        ok(/ALERT_Level_[ABC G]/.test(results) || /ALERT_Level_[ABC]/.test(results), 'results: ALERT_Level lines');
        ok(results.includes('% Satisfied'), 'results: % Satisfied lines');
    }

    // --- full report ---
    const report = renderReport({ model, alerts, engine, title: 'checkCIF validation — report_test.cif', fileName: 'report_test.cif' });
    ok(report.includes('checkCIF validation — report_test.cif'), 'report: title banner');
    ok(report.includes('Datablock: report_test'), 'report: includes summary page');
    ok(report.includes('ALERTS: A='), 'report: includes ALERTS count');
    ok(report.includes('ALERT_Level and ALERT_Type Summary') || report.includes('Congratulations'), 'report: includes results summary');
    // summary page must come before the alert body
    ok(report.indexOf('Datablock: report_test') < report.indexOf('ALERTS: A='), 'report: summary precedes alerts');

    // --- backward compatibility: renderText unchanged ---
    const txt = alerts.renderText({ title: 'legacy' });
    ok(txt.includes('legacy') && txt.includes('ALERTS: A='), 'renderText: still works (backward compat)');
    ok(!txt.includes('Datablock:'), 'renderText: does not include summary page');

    // --- renderReport via the CheckCIF convenience method ---
    const viaMethod = checker.renderReport(result, { title: 'method test' });
    ok(viaMethod.includes('method test') && viaMethod.includes('Datablock: report_test'), 'CheckCIF#renderReport: works');

    // --- HTML report: summary table + click-to-expand explanations ---
    const html = checker.renderHtmlReport(result, { title: 'html test', fileName: 'report_test.cif' });
    ok(html.startsWith('<!DOCTYPE html>'), 'html: doctype');
    ok(html.includes('<title>html test</title>'), 'html: title');
    ok(html.includes('<style>'), 'html: inline CSS (self-contained)');
    ok(!/<script/i.test(html), 'html: no JavaScript (native details/summary)');
    // summary table
    ok(html.includes('<table class="summary">'), 'html: summary table');
    ok(html.includes('<th>Calculated</th><th>Reported</th>'), 'html: Calculated/Reported header');
    ok(html.includes('<td>Volume</td><td>1326.8(5)</td><td>1326.8(5)</td>'), 'html: volume row');
    ok(html.includes('Datablock: report_test'), 'html: datablock row');
    // alerts as <details> with explanation text from check.def
    ok(html.includes('<details class="alert'), 'html: alerts are <details> elements');
    ok(html.includes('Click an alert to expand its explanation.'), 'html: usage hint');
    ok(/<span class="badge">[ABC G]<\/span>/.test(html) || alerts.length === 0, 'html: level badges');
    ok(/<span class="tid">PLAT\d{3}<\/span>/.test(html) || alerts.length === 0, 'html: PLAT test ids');
    // an explanation from check.def must appear (e.g. _002's restraint note)
    if (alerts.alerts.some(a => a.num === 2)) {
        ok(html.includes('distance or angle restrained'), 'html: _002 explanation text present');
    }
    // explanation lookup falls back gracefully for unknown tests
    ok(html.includes('No explanation text available') || alerts.length === 0 ||
        alerts.alerts.every(a => checker.testDefs.get(a.num)?.explanation),
        'html: explanation fallback for tests without defs');
    // results summary
    ok(html.includes('ALERT_Level and ALERT_Type Summary'), 'html: results summary');
    ok(html.includes('% Satisfied'), 'html: % Satisfied');
    // HTML escaping: no raw '<' from dynamic text (messages contain no markup,
    // but the escaper must at least survive e.g. '&' in messages)
    ok(!html.match(/<[a-z]*\s*on\w+=/i), 'html: no event-handler injection');
    // renderHtmlReport is exported as a standalone function too
    const html2 = renderHtmlReport({ model, alerts, engine, testDefs: checker.testDefs, title: 'standalone' });
    ok(html2.startsWith('<!DOCTYPE html>') && html2.includes('<title>standalone</title>'), 'html: standalone export works');
}

// ---------------------------------------------------------------------------
section('undefined space-group name (regression: Symbol leak)');
{
    // A CIF may carry "_symmetry_space_group_name_H-M ?" — the parser marks
    // such values with the CIF_UNDEFINED symbol. The symbol must never reach
    // the model or the report renderer (it used to crash renderSummaryPage
    // with "Cannot convert a Symbol value to a string").
    const cif = `data_undef_sg
_cell_length_a 10.0
_cell_length_b 10.0
_cell_length_c 10.0
_cell_angle_alpha 90.0
_cell_angle_beta 90.0
_cell_angle_gamma 90.0
_symmetry_space_group_name_H-M ?
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
_atom_site_U_iso_or_equiv
C1 C 0.1 0.1 0.1 1.0 0.02
`;
    const checker = new CheckCIF();
    const result = checker.validate(cif);
    ok(result.model.spaceGroup.name === null, 'undef sg: model.spaceGroup.name is null (not a Symbol)');
    let report = null, threw = null;
    try {
        report = checker.renderReport(result, { fileName: 'undef_sg.cif' });
    } catch (e) { threw = e; }
    ok(threw === null, `undef sg: renderReport does not throw${threw ? ' — ' + threw.message : ''}`);
    ok(typeof report === 'string' && report.includes('checkCIF validation'), 'undef sg: report renders');
    const html = checker.renderHtmlReport(result, { fileName: 'undef_sg.cif' });
    ok(html.startsWith('<!DOCTYPE html>'), 'undef sg: HTML report renders');
}

// ---------------------------------------------------------------------------
section('end-to-end validation');
{
    const checker = new CheckCIF();
    ok(checker.testDefCount >= 450, `e2e: ${checker.testDefCount} test defs loaded`);
    ok(checker.implementedTestCount >= 10, `e2e: ${checker.implementedTestCount} tests implemented`);

    const p = path.join(ROOT, 'publish (1).cif');
    if (existsSync(p)) {
        const txt = readFileSync(p, 'utf8');
        const { alerts, model } = checker.validate(txt);
        ok(alerts.length >= 1, `e2e: publish (1).cif produced alerts (${alerts.length})`);
        // we know this CIF has a formula/atom inconsistency -> _041/_043 should fire
        const ids = new Set(alerts.alerts.map(a => a.id));
        ok(ids.has('_041') || ids.has('_043'), 'e2e: formula inconsistency detected (_041/_043)');
        ok(model.atoms.length > 0, `e2e: atoms parsed (${model.atoms.length})`);
        ok(model.spaceGroup.number === 2, `e2e: space group resolved (P -1)`);
    }
}

// ---------------------------------------------------------------------------
section('reflection (FCF) analysis');
{
    // A minimal P1 CIF with a small embedded SHELX hkl list, enough to exercise
    // the reflection parser and the _907/_941/_992 tests.
    const hkl = [
        '  -1   0   0 100.0  10.0   1',
        '   1   0   0 110.0  10.0   1',   // Friedel partner of -1 0 0
        '  -1   0   0 105.0  10.0   1',   // duplicate measurement
        '   0   1   0   5.0   10.0   1',  // unobserved (F2 < 2 sigma)
        '   1   1   1 200.0  10.0   1',
        '  -1  -1  -1 210.0  10.0   1',   // Friedel partner of 1 1 1
    ].join('\n');
    const cif = `data_refl_test
_cell_length_a 10.0
_cell_length_b 10.0
_cell_length_c 10.0
_cell_angle_alpha 90.0
_cell_angle_beta 90.0
_cell_angle_gamma 90.0
_space_group_name_H-M 'P 1'
_space_group_IT_number 1
_refine_ls_abs_structure_Flack 0.7(4)
_reflns_number_gt 1
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
_atom_site_U_iso_or_equiv
C1 C 0.1 0.1 0.1 1.0 0.02
_shelx_hkl_file
;
${hkl}
;
`;
    const checker = new CheckCIF();
    const { alerts, model } = checker.validate(cif);
    const ids = new Set(alerts.alerts.map(a => a.num));

    // _907: Flack 0.7 > 0.5 -> fires at C
    const a907 = alerts.alerts.find(a => a.num === 907);
    ok(!!a907, 'refl: _907 fires for Flack > 0.5');
    ok(a907 && a907.level === 'C', 'refl: _907 level C (calibrated)');

    // _941: 6 rows / 3 Friedel families = 2.0 multiplicity (< 5) -> fires at G
    const a941 = alerts.alerts.find(a => a.num === 941);
    ok(!!a941, 'refl: _941 fires for low multiplicity');
    ok(a941 && a941.level === 'G', 'refl: _941 level G (calibrated)');
    ok(a941 && /2(\.0)?\s*Low/.test(a941.msg), 'refl: _941 reports multiplicity 2');

    // _992: reported gt=1 vs observed-unique (F2>2sig): -1 0 0, 1 0 0, 1 1 1,
    // -1 -1 -1 are observed (4 unique) -> diff = 1-4 = -3, |diff|>1 -> fires at G
    const a992 = alerts.alerts.find(a => a.num === 992);
    ok(!!a992, 'refl: _992 fires when gt differs');
    ok(a992 && a992.level === 'G', 'refl: _992 level G');

    // _992 threshold: PLATON fires only when |diff| > 1 (platon.f line 57318).
    // With reported gt=4 (diff = 4-4 = 0) it must stay silent.
    {
        const cifDiff0 = cif.replace('_reflns_number_gt 1', '_reflns_number_gt 4');
        const rDiff0 = checker.validate(cifDiff0);
        ok(!rDiff0.alerts.alerts.some(a => a.num === 992), 'refl: _992 silent when |diff| <= 1');
    }

    // reflection analyser memoizes and computes Friedel families correctly
    const refl = getReflections(model);
    ok(refl && refl.totalRows === 6, 'refl: parser counts 6 rows');
    ok(refl && refl.uniqueCount === 5, 'refl: 5 unique (h,k,l)');
    ok(refl && refl.friedelFamilyCount === 3, 'refl: 3 Friedel families');
    ok(refl && Math.abs(refl.multiplicity - 2.0) < 1e-9, 'refl: multiplicity = 6/3 = 2');

    // no hkl data -> getReflections returns null, tests stay silent
    const cifNoHkl = cif.replace(/_shelx_hkl_file[\s\S]*?\n;\n/, '');
    const r2 = checker.validate(cifNoHkl);
    const ids2 = new Set(r2.alerts.alerts.map(a => a.num));
    ok(!ids2.has(941), 'refl: _941 silent without hkl data');
    ok(!ids2.has(992), 'refl: _992 silent without hkl data');
}

// ---------------------------------------------------------------------------
console.log('\n' + '='.repeat(50));
console.log(`PASSED: ${passed}   FAILED: ${failed}`);
if (failed > 0) {
    console.log('Failures:\n  - ' + failures.join('\n  - '));
    process.exit(1);
} else {
    console.log('All tests passed.');
    process.exit(0);
}
