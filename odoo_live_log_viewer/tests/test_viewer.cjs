const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Element {
    constructor(id = '') {
        this.id = id;
        this.listeners = {};
        this.children = [];
        this.textContent = '';
        this.value = '';
        this.hidden = false;
        this.checked = false;
        this.classes = new Set();
        this.classList = { toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name) };
    }
    set innerHTML(_) { throw new Error('Unsafe HTML insertion'); }
    addEventListener(event, callback) { this.listeners[event] = callback; }
    appendChild(child) { this.children.push(child); }
    replaceChildren(fragment) { this.children = fragment.children; }
    click() { this.listeners.click?.(); }
    dispatch(event) { this.listeners[event]?.(); }
}

const source = fs.readFileSync(process.argv[2] || require('node:path').join(__dirname, '../static/src/js/log_viewer.js'), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const output = (text, cursor, extra = {}) => ({ text, cursor, reset: false, has_more: false, ...extra });
const response = (data, status = 200) => ({
    ok: status >= 200 && status < 300,
    status, redirected: false,
    headers: { get: () => 'application/json' },
    json: async () => data,
});

function harness() {
    const names = ['pause', 'clear', 'download', 'level', 'search', 'autoscroll', 'wrap',
        'message', 'console', 'lines', 'empty', 'count', 'updated', 'status', 'status-dot'];
    const elements = Object.fromEntries(names.map((name) => [name, new Element(`llv-${name}`)]));
    elements.level.value = 'ALL';
    elements.autoscroll.checked = true;
    const root = { dataset: { database: 'tenant-demo' } };
    const requests = [];
    const downloads = [];
    let downloadedBlob;
    const timers = new Map();
    let timerId = 0;
    const document = {
        readyState: 'complete',
        getElementById: (id) => id === 'live-log-viewer' ? root : elements[id.slice(4)],
        createElement: (tag) => {
            const element = new Element();
            if (tag === 'a') { element.click = () => downloads.push(element); }
            return element;
        },
        createDocumentFragment: () => new Element(),
    };
    const window = { location: { origin: 'https://odoo.test' }, addEventListener() {} };
    const context = vm.createContext({
        document, window, URL: class extends URL {
            static createObjectURL(blob) { downloadedBlob = blob; return 'blob:test'; }
            static revokeObjectURL() {}
        }, Blob, AbortController, console,
        setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; },
        clearTimeout: (id) => timers.delete(id),
        fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url: String(url), options, resolve, reject })),
    });
    vm.runInContext(source, context);
    function runPoll() {
        const entry = [...timers].find(([, timer]) => timer.delay !== 12000);
        assert.ok(entry, 'expected a scheduled poll');
        timers.delete(entry[0]); entry[1].callback();
        return requests.at(-1);
    }
    return {
        elements, requests, timers, runPoll, downloads,
        downloadedBlob: () => downloadedBlob,
        rows: () => elements.lines.children.map((line) => line.textContent),
    };
}

async function main() {
    let checks = 0;
    const h = harness();
    assert.match(h.requests[0].url, /db=tenant-demo/); checks++;
    const first = '2026-12-03 12:00:00,001 12 INFO tenant-demo demo: ready\n'
        + '2026-12-03 12:00:00,002 12 ERROR tenant-demo demo: failed\n'
        + 'Traceback (most recent call last):\n'
        + '  <img src=x onerror=alert(1)>\npartial';
    h.requests[0].resolve(response(output(first, '1:2:100'))); await flush();
    assert.equal(h.elements.status.textContent, 'Live');
    assert.equal(h.rows().length, 5);
    assert.equal(h.rows()[3], '  <img src=x onerror=alert(1)>'); checks++;
    h.elements.level.value = 'ERROR'; h.elements.level.dispatch('change');
    assert.equal(h.rows().length, 4); checks++;
    h.elements.search.value = 'TRACEBACK'; h.elements.search.dispatch('input');
    assert.equal(h.rows().length, 1); checks++;
    h.elements.download.click();
    assert.match(h.downloads[0].download, /^odoo-tenant-demo-.*\.log$/);
    assert.equal(await h.downloadedBlob().text(), 'Traceback (most recent call last):'); checks++;
    // The blob cleanup timer is not a poll timer.
    for (const [id, timer] of h.timers) { if (timer.delay === 1000) h.timers.delete(id); }
    h.elements.search.value = ''; h.elements.level.value = 'ALL';
    const next = h.runPoll();
    assert.match(next.url, /cursor=1%3A2%3A100/);
    next.resolve(response(output(' continued\n', '1:2:112'))); await flush();
    assert.equal(h.rows().at(-1), 'partial continued'); checks++;
    h.elements.wrap.checked = true; h.elements.wrap.dispatch('change');
    assert.ok(h.elements.console.classes.has('llv-wrap')); checks++;

    const pending = h.runPoll();
    h.elements.pause.click();
    pending.resolve(response(output('during pause\n', '1:2:150'))); await flush();
    assert.equal(h.elements.status.textContent, 'Paused');
    assert.ok(!h.rows().includes('during pause'));
    h.elements.pause.click();
    const resumed = h.runPoll();
    assert.match(resumed.url, /cursor=1%3A2%3A112/);
    resumed.resolve(response(output('during pause\n', '1:2:150'))); await flush();
    assert.ok(h.rows().includes('during pause')); checks++;

    const clearing = h.runPoll();
    h.elements.clear.click();
    clearing.resolve(response(output('stale response\n', '1:2:200'))); await flush();
    assert.equal(h.rows().length, 0);
    const afterClear = h.runPoll();
    assert.match(afterClear.url, /cursor=1%3A2%3A200/);
    afterClear.resolve(response(output('fresh response\n', '1:2:220'))); await flush();
    assert.deepEqual(h.rows(), ['fresh response']); checks++;

    const rotation = h.runPoll();
    rotation.resolve(response(output('new file\n', '1:3:10', { reset: true }))); await flush();
    assert.deepEqual(h.rows(), ['new file']);
    assert.match(h.elements.message.textContent, /rotated/); checks++;

    const denied = h.runPoll();
    denied.resolve(response({ error: 'Access revoked' }, 403)); await flush();
    assert.equal(h.elements.status.textContent, 'Stopped');
    assert.match(h.elements.message.textContent, /revoked/);
    assert.equal(h.timers.size, 0); checks++;

    const large = harness();
    large.requests[0].resolve(response(output(Array.from({ length: 4000 }, (_, i) => `line ${i}\n`).join(''), '2:3:50000')));
    await flush();
    assert.equal(large.rows().length, 3000);
    assert.equal(large.rows()[0], 'line 1000'); checks++;
    const retry = large.runPoll(); retry.reject(new Error('offline')); await flush();
    assert.equal(large.elements.status.textContent, 'Reconnecting');
    assert.ok([...large.timers.values()].some((timer) => timer.delay === 4000)); checks++;

    const invalid = harness();
    invalid.requests[0].resolve(response({ error: 'Configure logfile' }, 409)); await flush();
    assert.equal(invalid.elements.status.textContent, 'Stopped');
    assert.equal(invalid.timers.size, 0); checks++;

    const login = harness();
    login.requests[0].resolve({ ...response({}), redirected: true }); await flush();
    assert.equal(login.elements.status.textContent, 'Stopped'); checks++;

    const installing = harness();
    installing.requests[0].resolve({ ...response({}, 503), headers: { get: () => 'text/html' } });
    await flush();
    assert.equal(installing.elements.status.textContent, 'Reconnecting');
    installing.runPoll().resolve(response(output('Loading module sale\n', '1:2:99')));
    await flush();
    assert.match(installing.rows()[0], /Loading module sale/); checks++;
    const noise = harness();
    noise.requests[0].resolve(response(output([
        '2026-12-08 10:00:00,000 42 INFO demo werkzeug: 127.0.0.1 - - "GET /live_log_viewer/read?db=demo HTTP/1.1" 200 -',
        '2026-12-08 10:00:00,000 42 INFO demo werkzeug: 127.0.0.1 - - "GET /web HTTP/1.1" 200 -',
        '2026-12-08 10:00:00,000 42 ERROR demo custom: failure at /live_log_viewer/read',
    ].join('\n') + '\n', '1:2:100')));
    await flush();
    assert.equal(noise.rows().length, 2);
    assert.match(noise.rows()[0], /GET \/web/);
    assert.match(noise.rows()[1], /failure at/); checks++;
    const odoo20 = harness();
    odoo20.requests[0].resolve(response(output([
        '2026-12-08 09:59:37,100 468153 INFO live_log odoo.http.server: 127.0.0.1 S/0mgmYgrV - [08/Dec/2026 09:59:37] "GET /live_log_viewer/read?db=live_log&cursor=66312%3A3941773%3A252046 HTTP/1.1" 200 1629 3 0.002 0.005 rw',
        '2026-12-08 11:00:33,364 540507 INFO live_log odoo.http.server: 127.0.0.1 session - [08/Dec/2026 11:00:33] "GET /live_log_viewer?db=live_log HTTP/1.1" 200 4044 6 0.01 0.024 rw',
        '2026-12-08 11:00:34,000 540507 INFO live_log odoo.http.server: 127.0.0.1 session - "GET /live_log_viewer/access HTTP/1.1" 200 -',
        '2026-12-08 11:00:34,000 540507 INFO live_log odoo.modules.loading: Loading module sale (12/42)',
        '2026-12-08 11:00:34,000 540507 INFO live_log odoo.modules.loading: loading sale/views/sale_order_views.xml',
        '2026-12-08 11:00:34,000 540507 ERROR live_log custom: failed /live_log_viewer/read',
        '2026-12-08 11:00:34,000 540507 INFO live_log odoo.http.server: 127.0.0.1 session - "GET /live_log_viewer_other HTTP/1.1" 200 -',
    ].join('\n') + '\n', '1:2:200')));
    await flush();
    assert.equal(odoo20.rows().length, 4);
    assert.match(odoo20.rows()[0], /Loading module sale/);
    assert.match(odoo20.rows()[1], /loading sale\/views/);
    assert.match(odoo20.rows()[2], /failed/);
    assert.match(odoo20.rows()[3], /live_log_viewer_other/); checks++;
    console.log(`${checks} JavaScript viewer checks passed (Node DOM harness; not a browser/Odoo runtime).`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
