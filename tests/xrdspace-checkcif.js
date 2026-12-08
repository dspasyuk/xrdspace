#!/usr/bin/env node
// Copyright (c) 2026 Denis Spasyuk. MIT License.
// Integration tests for the checkcif modules (src/checkcif/) and the
// --checkcif CLI mode. Self-contained: the CIF used for validation is
// generated inline, so the test works without the (git-ignored) publish*.cif
// fixtures.

import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
    if (cond) { pass++; console.log(`  ok   ${name}`); }
    else { fail++; console.error(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, '..', 'src', 'xrdspace.js');

// Minimal P1 structure: cubic cell, three atoms. Enough for the engine to
// build a model and run the general (_0xx) tests.
const CIF = `data_test
_cell_length_a 10.0
_cell_length_b 10.0
_cell_length_c 10.0
_cell_angle_alpha 90.0
_cell_angle_beta 90.0
_cell_angle_gamma 90.0
_space_group_name_H-M 'P 1'
_space_group_IT_number 1
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
_atom_site_U_iso_or_equiv
C1 C 0.1 0.1 0.1 1.0 0.02
O1 O 0.2 0.2 0.2 1.0 0.02
H1 H 0.3 0.3 0.3 1.0 0.02
`;

console.log('xrdspace checkcif integration tests');

// --- the checkcif modules are importable ---

console.log('module import');
let CheckCIF = null;
try {
    ({ CheckCIF } = await import('../src/checkcif/index.js'));
} catch (e) {
    check('import checkcif', false, e.message);
}
if (CheckCIF) {
    check('import checkcif', true);
    const checker = new CheckCIF();
    check(`test defs loaded (${checker.testDefCount})`, checker.testDefCount >= 450);
    check(`tests implemented (${checker.implementedTestCount})`, checker.implementedTestCount >= 10);

    // --- space-group dictionary is shared with xrdspace (single source) ---

    console.log('space-group sharing');
    const { resolveSpaceGroup } = await import('../src/checkcif/space-groups.js');
    const sg14 = resolveSpaceGroup(14);
    check('resolve IT number 14', sg14 && sg14.hm === 'P 1 21/c 1', sg14 ? sg14.hm : 'null');
    const sgHm = resolveSpaceGroup('P 1 21/c 1');
    check('resolve full HM "P 1 21/c 1"', sgHm && sgHm.id === 14, sgHm ? `id ${sgHm.id}` : 'null');
    // NOTE: HM matching is exact (space/case-insensitive) — the short form
    // "P 21/c" does not match the dictionary's full symbol "P 1 21/c 1";
    // use the IT number or the full symbol for non-unique settings.
    check('short HM "P 21/c" is not resolved (known limitation)', resolveSpaceGroup('P 21/c') === null);

    // --- in-process validation ---

    console.log('validation');
    const { alerts, model } = checker.validate(CIF);
    check('model has 3 atoms', model.atoms.length === 3, `got ${model.atoms.length}`);
    check('space group resolved (P 1)', model.spaceGroup && model.spaceGroup.number === 1);
    check(`alerts produced (${alerts.length})`, alerts.length >= 1);
    const txt = alerts.renderText({ title: 'smoke test' });
    check('renderText includes title', typeof txt === 'string' && txt.includes('smoke test'));
    check('renderText includes alert levels', /LEVEL [A-CG]/.test(txt) || alerts.length === 0);
    // Full report: summary page + alerts + results summary.
    const full = checker.renderReport({ alerts, model }, { title: 'smoke test', fileName: 'smoke.cif' });
    check('renderReport includes summary page', full.includes('Datablock: test'));
    check('renderReport includes Calculated/Reported table', /Calculated\s+Reported/.test(full));
    check('renderReport includes space group', full.includes('Space group'));
    check('renderReport summary precedes alerts', full.indexOf('Datablock: test') < full.indexOf('ALERTS: A='));
    check('renderReport includes results summary', /ALERT_Level and ALERT_Type Summary|Congratulations/.test(full));
}

// --- CLI end-to-end ---

console.log('CLI (--checkcif)');
const dir = mkdtempSync(path.join(tmpdir(), 'xrdspace-checkcif-'));
try {
    const f1 = path.join(dir, 'one.cif');
    const f2 = path.join(dir, 'two.cif');
    writeFileSync(f1, CIF);
    writeFileSync(f2, CIF);

    // Single file: exit 0, report on stdout, status line on stderr.
    let r = spawnSync(process.execPath, [CLI, '--checkcif', f1], { encoding: 'utf8', timeout: 120000 });
    check('single file exit 0', r.status === 0, `status ${r.status}: ${r.stderr.slice(0, 200)}`);
    check('stdout has report title', r.stdout.includes('checkCIF validation'));
    check('stdout has summary page', r.stdout.includes('Datablock: test'));
    check('stdout has alert summary', /ALERTS:/.test(r.stdout));
    check('stdout has results summary', /ALERT_Level and ALERT_Type Summary|Congratulations/.test(r.stdout));
    check('stderr has test-def status line', /test definitions loaded/.test(r.stderr));

    // Multiple files in one run.
    r = spawnSync(process.execPath, [CLI, '--checkcif', f1, f2], { encoding: 'utf8', timeout: 120000 });
    check('two files exit 0', r.status === 0, `status ${r.status}`);
    check('both reports rendered', (r.stdout.match(/checkCIF validation/g) || []).length === 2);

    // No file given: exit 1 with a usage error.
    r = spawnSync(process.execPath, [CLI, '--checkcif'], { encoding: 'utf8', timeout: 60000 });
    check('no file exit 1', r.status === 1, `status ${r.status}`);
    check('no file error message', r.stderr.includes('needs at least one CIF file'));

    // Missing file: exit 1.
    r = spawnSync(process.execPath, [CLI, '--checkcif', path.join(dir, 'gone.cif')], { encoding: 'utf8', timeout: 60000 });
    check('missing file exit 1', r.status === 1, `status ${r.status}`);
    check('missing file error message', r.stderr.includes('file not found'));

    // --html: self-contained HTML report on stdout.
    r = spawnSync(process.execPath, [CLI, '--checkcif', f1, '--html'], { encoding: 'utf8', timeout: 120000 });
    check('--html exit 0', r.status === 0, `status ${r.status}: ${r.stderr.slice(0, 200)}`);
    check('--html stdout is HTML', r.stdout.startsWith('<!DOCTYPE html>'));
    check('--html has summary table', r.stdout.includes('<table class="summary">'));
    check('--html has click-to-expand alerts', r.stdout.includes('<details class="alert'));
    check('--html has explanation hint', r.stdout.includes('Click an alert to expand its explanation.'));
    check('--html has no script tags', !/<script/i.test(r.stdout));

    // --htmlout: HTML report written to a file (implies --html).
    const htmlOut = path.join(dir, 'report.html');
    r = spawnSync(process.execPath, [CLI, '--checkcif', f1, '--htmlout', htmlOut], { encoding: 'utf8', timeout: 120000 });
    check('--htmlout exit 0', r.status === 0, `status ${r.status}: ${r.stderr.slice(0, 200)}`);
    check('--htmlout writes file', existsSync(htmlOut));
    const htmlText = existsSync(htmlOut) ? readFileSync(htmlOut, 'utf8') : '';
    check('--htmlout file is HTML', htmlText.startsWith('<!DOCTYPE html>'));
    check('--htmlout stdout not HTML', !r.stdout.startsWith('<!DOCTYPE html>'));
    check('--htmlout status line on stderr', r.stderr.includes('HTML report written to'));
} finally {
    rmSync(dir, { recursive: true, force: true });
}

console.log('');
console.log(`PASSED: ${pass}   FAILED: ${fail}`);
process.exit(fail > 0 ? 1 : 0);