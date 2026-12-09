// portal/public/js/app.js — portal shell: hash router + home page.

import { el, fact } from './ui.js';
import { renderCheckcif } from './tools/checkcif.js';
import { renderSpacegroup } from './tools/spacegroup.js';
import { renderMerge } from './tools/merge.js';

let health = null;

const routes = {
    '': { render: renderHome },
    'checkcif': { render: renderCheckcif },
    'spacegroup': { render: (view) => renderSpacegroup(view, health) },
    'merge': { render: renderMerge },
};

function currentRoute() {
    const name = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('?')[0];
    return routes[name] ? name : '';
}

function navigate() {
    const name = currentRoute();
    for (const a of document.querySelectorAll('#nav a')) {
        a.classList.toggle('active', a.dataset.route === name);
    }
    const view = document.getElementById('view');
    view.innerHTML = '';
    routes[name].render(view, health);
    window.scrollTo(0, 0);
}

function renderHome(view) {
    view.append(
        el('h1', {}, 'Crystallography in your browser'),
        el('p', { class: 'sub' },
            'The xrdspace engine — space-group determination, checkCIF/PLATON validation and ',
            'merging statistics — running entirely client-side. The server only serves static files.'),
        el('div', { class: 'privacy' },
            el('strong', {}, 'Your data stays with you. '),
            'Reflection and CIF files are read by the browser (File API) and processed in Web Workers. ',
            'Nothing is uploaded, nothing is stored on the server.'),
    );

    const cards = el('div', { class: 'card-grid' },
        el('a', { class: 'card tool-card', href: '#/checkcif' },
            el('h3', {}, 'checkCIF validation'),
            el('p', {}, 'Validate CIF files against the 545-test checkCIF/PLATON suite. IUCr-style reports with click-to-expand ALERT explanations (text + HTML).')),
        el('a', { class: 'card tool-card', href: '#/spacegroup' },
            el('h3', {}, 'Space-group determination'),
            el('p', {}, 'From HKL/MTZ data: crystal system, Laue class, absences, centering, centricity and ranked candidates over all 530 space groups.')),
        el('a', { class: 'card tool-card', href: '#/merge' },
            el('h3', {}, 'Merging statistics'),
            el('p', {}, 'Rmerge / Rmeas / Rpim, completeness, redundancy and resolution limits under the determined Laue class.')),
    );
    view.append(cards);

    // Engine info (from /api/health).
    const info = el('div', { class: 'card' }, el('p', { class: 'sub' }, 'Checking engine…'));
    view.append(info);
    (async () => {
        try {
            health = await (await fetch('/api/health')).json();
            info.innerHTML = '';
            info.append(
                el('div', { class: 'factgrid' },
                    fact('xrdspace engine', `v${health.xrdspace}`),
                    fact('Node.js (server)', health.node),
                    fact('Compute location', 'browser (Web Workers)'),
                ),
                health.demo ? el('p', {}, el('a', { href: '/demo/', style: 'color:var(--accent)' }, 'Open the interactive 3D walkthrough →')) : null,
            );
            document.getElementById('engineVersion').textContent = `v${health.xrdspace}`;
            if (health.demo) document.getElementById('demoLink').hidden = false;
        } catch {
            info.innerHTML = '';
            info.append(el('p', { class: 'status error' }, 'Engine info unavailable (/api/health failed).'));
        }
        // Re-render the current route now that health is known (the space-group
        // tool shows the 3D-demo link only when the demo exists).
        if (currentRoute() === 'spacegroup') navigate();
    })();
}

window.addEventListener('hashchange', navigate);
navigate();
