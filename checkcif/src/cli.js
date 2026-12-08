#!/usr/bin/env node
// checkcif — command-line validator.
//
// Usage:
//   node checkcif.js <file.cif> [options]      (preferred — root entry)
//   node src/cli.js  <file.cif> [options]      (legacy path)
//
// Options:
//   --json            emit JSON instead of text
//   --html            emit a self-contained HTML report (click an alert to
//                     expand its explanation) instead of text
//   --htmlout <file>  write the HTML report to <file> (implies --html)
//   --level <map>     path to a JSON file of {testNumber: level} overrides
//   --checkdef <file> use an external check.def instead of the embedded one
//   --help
//
// This module exports runCli(argv) so the root checkcif.js entry can reuse it.
// It also auto-runs when invoked directly as the main module.

import { readFileSync, writeFileSync } from 'node:fs';
import { CheckCIF } from './index.js';

function parseArgs(argv) {
    const args = { files: [], json: false, html: false, htmlOut: null, levelMap: null, checkDef: null };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--json') args.json = true;
        else if (a === '--html') args.html = true;
        else if (a === '--htmlout') { args.html = true; args.htmlOut = argv[++i]; }
        else if (a === '--level') args.levelMap = argv[++i];
        else if (a === '--checkdef') args.checkDef = argv[++i];
        else if (a === '--help' || a === '-h') args.help = true;
        else if (a.startsWith('-')) { /* ignore unknown flags */ }
        else args.files.push(a);
    }
    return args;
}

/**
 * Run the checkCIF command-line validator.
 * @param {string[]} argv — arguments after the node script path (no node/checkcif prefix)
 */
export function runCli(argv) {
    const args = parseArgs(argv);
    if (args.help || args.files.length === 0) {
        console.log('Usage: node checkcif.js <file.cif> [...] [--json] [--html] [--htmlout file] [--level map.json] [--checkdef file]');
        return args.files.length === 0 ? 1 : 0;
    }

    let checkDefText;
    if (args.checkDef) checkDefText = readFileSync(args.checkDef, 'utf8');
    let levelOverrides = null;
    if (args.levelMap) levelOverrides = JSON.parse(readFileSync(args.levelMap, 'utf8'));

    const checker = new CheckCIF({
        ...(checkDefText ? { checkDefText } : {}),
        ...(levelOverrides ? { levelOverrides } : {}),
    });

    console.error(`checkcif: ${checker.testDefCount} test definitions loaded, ${checker.implementedTestCount} tests implemented`);

    let exitCode = 0;
    for (const file of args.files) {
        const cifText = readFileSync(file, 'utf8');
        const result = checker.validate(cifText);
        if (args.json) {
            console.log(JSON.stringify(result.alerts.toJSON(), null, 2));
        } else if (args.html) {
            const html = checker.renderHtmlReport(result, { title: `checkCIF validation — ${file}`, fileName: file });
            if (args.htmlOut) {
                writeFileSync(args.htmlOut, html);
                console.error(`checkcif: HTML report written to ${args.htmlOut}`);
            } else {
                console.log(html);
            }
        } else {
            console.log(checker.renderReport(result, { title: `checkCIF validation — ${file}`, fileName: file }));
        }
    }
    return exitCode;
}

// Auto-run when this file is the main module (node src/cli.js ...).
if (typeof process !== 'undefined' && process.argv?.[1] &&
    /(^|[\\/])cli\.js$/.test(process.argv[1])) {
    process.exitCode = runCli(process.argv.slice(2));
}
