// checkcif — test registry.
//
// Aggregates all test implementations into a single Map<testNumber, implFn>.
// Add new categories here as they are implemented.

import { generalTests } from './general.js';
import { general2Tests } from './general2.js';
import { general3Tests } from './general3.js';
import { cellSymTests } from './cellsym.js';
import { cellsym2Tests } from './cellsym2.js';
import { adpTests } from './adp.js';
import { intraGeomTests } from './intrageom.js';
import { variaTests } from './varia.js';
import { reflectionTests } from './reflections.js';

export function buildRegistry() {
    const reg = new Map();
    for (const [num, fn] of generalTests) reg.set(num, fn);
    for (const [num, fn] of general2Tests) reg.set(num, fn);
    for (const [num, fn] of general3Tests) reg.set(num, fn);
    for (const [num, fn] of cellSymTests) reg.set(num, fn);
    for (const [num, fn] of cellsym2Tests) reg.set(num, fn);
    for (const [num, fn] of adpTests) reg.set(num, fn);
    for (const [num, fn] of intraGeomTests) reg.set(num, fn);
    for (const [num, fn] of variaTests) reg.set(num, fn);
    for (const [num, fn] of reflectionTests) reg.set(num, fn);
    // Future categories:
    // ... etc
    return reg;
}

export { generalTests, general2Tests, general3Tests, cellSymTests, cellsym2Tests, adpTests, intraGeomTests, variaTests, reflectionTests };
