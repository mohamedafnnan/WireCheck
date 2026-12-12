const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'site', 'app.js'), 'utf8');
const topology3DSource = fs.readFileSync(path.join(root, 'site', 'topology-3d.js'), 'utf8');

function dashboard(localStorage = undefined) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, {
          id,
          innerHTML: '',
          textContent: '',
          className: '',
          value: '',
          hidden: false,
          style: {},
          firstChild: { textContent: '' },
          setAttribute(name, value) { this[name] = value; },
          addEventListener() {},
        });
      }
      return elements.get(id);
    },
    querySelectorAll() { return []; },
  };
  const wirecheck3D = {
    updates: [],
    resets: 0,
    zooms: [],
    mounts: 0,
    update(parts, pins) { this.updates.push({ parts: JSON.parse(JSON.stringify(parts)), pins: { ...pins } }); },
    reset() { this.resets += 1; },
    zoom(direction) { this.zooms.push(direction); },
    mount() { this.mounts += 1; },
  };
  const window = { WireCheck3D: wirecheck3D, addEventListener() {} };
  const sockets = [];
  class MockWebSocket {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = MockWebSocket.OPEN; this.sent = []; sockets.push(this); }
    send(message) { this.sent.push(message); }
    close() { this.readyState = 3; this.closed = true; this.onclose?.({ type: 'close' }); }
  }
  const sandbox = {
    document,
    window,
    navigator: {},
    structuredClone,
    TextEncoder,
    TextDecoder,
    WebSocket: MockWebSocket,
    fetch: async () => ({ text: async () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage,
    console,
    alert() {},
  };
  vm.runInNewContext(appSource, sandbox);
  return { api: sandbox.__wirecheck, elements, element: id => document.getElementById(id), window, sockets };
}

test('telemetry maps supported component results into shared dashboard states', () => {
  const { api } = dashboard();
  api.state.parts = [
    { name: 'I2C', type: 'I', arg: 60, state: 'unknown' },
    { name: 'DHT', type: 'D', arg: 4, state: 'unknown' },
    { name: 'Signal', type: 'S', arg: 32, state: 'unknown' },
    { name: 'Button', type: 'B', arg: 13, state: 'unknown' },
    { name: 'Buzzer', type: 'Z', arg: 25, state: 'check' },
    { name: 'LED', type: 'O', arg: 26, state: 'check' },
  ];
  api.applyTelemetry({
    cfg: api.command().id,
    r: [0, 1, -1, 1, 0, 0],
    found: [60],
    reversed: [],
  });
  assert.deepEqual(Array.from(api.state.parts, part => part.state), [
    'ok', 'ok', 'check', 'check', 'check', 'check',
  ]);
});

test('every catalog module exposes a complete relevant connection map', () => {
  const { api } = dashboard();
  assert.ok(api.COMPONENT_CATALOG.length > 0);
  for (const item of api.COMPONENT_CATALOG) {
    assert.ok(api.CATALOG_CONNECTIONS[item.id], `${item.id} is missing a connection map`);
    assert.ok(api.CATALOG_CONNECTIONS[item.id].length >= 3, `${item.id} needs at least power, ground, and signal/bus connections`);
    assert.deepEqual(item.connections, api.CATALOG_CONNECTIONS[item.id]);
    assert.ok(item.connections.every(connection => typeof connection === 'string' && connection.trim()));
  }
  assert.equal(api.CATALOG_CONNECTIONS.hcsr04.length, 4);
});

test('GPIO budgeting accounts for multi-pin sensors and shared I²C devices', () => {
  const { api, element } = dashboard();
  const hcsr04 = api.COMPONENT_CATALOG.find(item => item.id === 'hcsr04');
  const rotary = api.COMPONENT_CATALOG.find(item => item.id === 'rotary');
  const oled = api.COMPONENT_CATALOG.find(item => item.id === 'oled096');
  assert.equal(api.gpioRequirement({ name: hcsr04.name, type: hcsr04.type, arg: hcsr04.arg }), 2);
  assert.equal(api.gpioRequirement({ name: rotary.name, type: rotary.type, arg: rotary.arg }), 3);
  assert.equal(api.gpioRequirement({ name: oled.name, type: oled.type, arg: oled.arg }), 0);

  api.state.parts = [
    { name: hcsr04.name, type: hcsr04.type, arg: 27, state: 'unknown' },
    { name: rotary.name, type: rotary.type, arg: 14, state: 'unknown' },
    { name: oled.name, type: oled.type, arg: 60, state: 'unknown' },
  ];
  const budget = api.gpioBudget();
  assert.equal(budget.available, 15);
  assert.equal(budget.required, 5);
  assert.equal(budget.remaining, 10);
  assert.doesNotThrow(() => api.validateProject({ board: 'esp32_30', sda: 21, scl: 22, vcc_sense: null, gnd_sense: null }, api.state.parts));

  api.renderComponents();
  assert.match(element('gpio-budget').textContent, /GPIO budget: 5 needed · 10 free/);
  assert.match(element('component-list').innerHTML, /2 GPIOs/);
  assert.match(element('component-list').innerHTML, /3 GPIOs/);
  assert.match(element('component-list').innerHTML, /0 GPIO/);
});

test('hardware connection successes and failures are recorded in history', () => {
  const { api } = dashboard();
  api.state.parts = [{ name: 'DHT', type: 'D', arg: 4, state: 'unknown' }];
  const sample = () => ({ cfg: api.command().id, r: [0], found: [], reversed: [] });

  api.applyTelemetry(sample());
  assert.equal(api.state.events[0].component, 'DHT');
  assert.equal(api.state.events[0].action, 'Connection failed');

  api.applyTelemetry({ ...sample(), r: [1] });
  assert.equal(api.state.events[0].action, 'Connection succeeded');
  assert.equal(api.state.events.length, 2);

  api.applyTelemetry({ ...sample(), r: [1] });
  assert.equal(api.state.events.length, 2, 'unchanged telemetry should not duplicate history entries');
});

test('OLED components expose a hardware test action and update status colors', () => {
  const { api, element } = dashboard();
  api.state.parts = [{ name: '0.96″ SSD1306 OLED', type: 'I', arg: 60, state: 'unknown' }];
  api.render();
  assert.match(element('diagnostic-cards').innerHTML, /Test OLED pattern/);
  assert.match(element('diagnostic-cards').innerHTML, /state-pill unknown/);

  api.applyTelemetry({ cfg: api.command().id, r: [0], found: [60], reversed: [] });
  assert.match(element('diagnostic-cards').innerHTML, /state-pill ok/);
  assert.match(element('metrics').innerHTML, /Working/);
  assert.match(element('wiring-map').innerHTML, /wire-line ok/);

  api.applyTelemetry({ cfg: api.command().id, r: [0], found: [], reversed: [] });
  assert.match(element('diagnostic-cards').innerHTML, /state-pill check/);
  assert.match(element('wiring-map').innerHTML, /wire-line check/);
});

test('telemetry with a stale configuration ID cannot mutate dashboard state', () => {
  const { api } = dashboard();
  const before = Array.from(api.state.parts, part => part.state);
  api.applyTelemetry({ cfg: api.command().id + 1, r: [1, 1], found: [60], reversed: [] });
  assert.deepEqual(Array.from(api.state.parts, part => part.state), before);
  assert.equal(api.state.connected, false);
});

test('logical topology and Three.js updates handle zero, one, and multiple components', () => {
  const { api, elements, window } = dashboard();
  const componentHost = elements.get('topology-components');

  api.state.parts = [];
  assert.doesNotThrow(() => api.renderTopology());
  assert.equal(componentHost.innerHTML, '');
  assert.equal(window.WireCheck3D.updates.at(-1).parts.length, 0);

  api.state.parts = [{ name: 'Only', type: 'I', arg: 60, state: 'fault' }];
  api.state.sda = 23;
  assert.doesNotThrow(() => api.renderTopology());
  assert.match(componentHost.innerHTML, /Only/);
  assert.match(componentHost.innerHTML, /topology-component fault/);
  assert.deepEqual(window.WireCheck3D.updates.at(-1).pins,
    { sda: 23, scl: 22, vcc_sense: null, gnd_sense: null });
  assert.equal(window.WireCheck3D.updates.at(-1).parts[0].state, 'fault');
  assert.equal(window.WireCheck3D.updates.at(-1).parts[0].connections.length, 4);

  api.state.parts.push({ name: 'Second', type: 'D', arg: 4, state: 'check' });
  assert.doesNotThrow(() => api.renderTopology());
  assert.match(componentHost.innerHTML, /Second/);
  assert.match(componentHost.innerHTML, /topology-component check/);
  assert.equal(window.WireCheck3D.updates.at(-1).parts.length, 2);
  assert.equal(window.WireCheck3D.updates.at(-1).parts[1].connections.length, 4);
});

test('bridge disconnect clears hardware evidence and rerenders map, diagnostics, and 3D status', async () => {
  const { api, elements, element, window, sockets } = dashboard();
  api.state.parts = [
    { name: 'OLED', type: 'I', arg: 60, state: 'unknown' },
    { name: 'DHT', type: 'D', arg: 4, state: 'unknown' },
  ];
  api.state.vcc_sense = 32;
  api.state.gnd_sense = 33;
  api.state.pairPending = true;
  api.state.transport = 'bridge';
  element('wifi-ip').value = '192.0.2.8';
  element('connect-transport').onclick();
  const socket = sockets[0];
  socket.onopen();
  socket.onmessage({ data: JSON.stringify({ type: 'ready', session: 'abcdefghijklmnop' }) });
  socket.onmessage({ data: JSON.stringify({ type: 'connected', host: '192.0.2.8' }) });
  socket.onmessage({ data: JSON.stringify({ type: 'line', line: JSON.stringify({
    cfg: api.command().id,
    r: [1, 1],
    found: [60],
    reversed: [],
    rail: { vcc_mv: 3300, vcc_state: 'ok', gnd_mv: 0, gnd_state: 'ok' },
    gpio_pair: { a: 26, b: 27, result: 'separate', agreement: 100 },
  }) }) });

  assert.deepEqual(Array.from(api.state.parts, part => part.state), ['ok', 'ok']);
  assert.match(element('wiring-map').innerHTML, /wire-line ok/);
  assert.match(element('diagnostic-cards').innerHTML, /state-pill ok/);
  assert.equal(api.state.rail.vcc_state, 'ok');
  assert.ok(api.state.pair);

  socket.onclose();
  socket.onmessage({ data: JSON.stringify({ type: 'line', line: JSON.stringify({
    cfg: api.command().id, r: [0, 0], found: [], reversed: [],
  }) }) });
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(api.state.connected, false);
  assert.deepEqual(Array.from(api.state.parts, part => part.state), ['unknown', 'unknown']);
  assert.match(element('wiring-map').innerHTML, /wire-line unknown/);
  assert.doesNotMatch(element('wiring-map').innerHTML, /wire-line ok/);
  assert.match(element('diagnostic-cards').innerHTML, /state-pill unknown/);
  assert.match(element('metrics').innerHTML, /VCC unknown · Ground path unknown/);
  assert.equal(api.state.rail, null);
  assert.equal(api.state.pair, null);
  assert.equal(api.state.pairPending, false);
  assert.ok(window.WireCheck3D.updates.at(-1).parts.every(part => part.state === 'unknown'));
  assert.match(elements.get('topology-components').innerHTML, /topology-component unknown/);
  assert.equal(element('transport-note').textContent, 'Wi-Fi bridge disconnected.');
});

test('disconnect without a hardware session preserves simulator and manual statuses', async () => {
  const { api, element, window } = dashboard();
  api.state.transport = 'sim';
  api.state.parts = [{ name: 'Manual result', type: 'O', arg: 26, state: 'fault' }];
  api.state.rail = { vcc_mv: -1, vcc_state: 'unknown', gnd_mv: -1, gnd_state: 'unknown' };
  api.state.pair = { a: 27, b: 32, result: 'separate', agreement: 100 };
  api.render();
  await api.disconnectTransport(false);

  assert.equal(api.state.parts[0].state, 'fault');
  assert.match(element('wiring-map').innerHTML, /wire-line fault/);
  assert.match(element('diagnostic-cards').innerHTML, /state-pill fault/);
  assert.equal(api.state.pair.result, 'separate');
  assert.equal(window.WireCheck3D.updates.at(-1).parts[0].state, 'fault');
});

test('browser 3D view loads the CC0 GLB through locally bundled Three.js and GLTFLoader', () => {
  const html = fs.readFileSync(path.join(root, 'site', 'index.html'), 'utf8');
  const attribution = fs.readFileSync(path.join(root, 'site', 'assets', 'README.md'), 'utf8');
  const vendorNotes = fs.readFileSync(path.join(root, 'site', 'vendor', 'README.md'), 'utf8');
  const vendorLicense = fs.readFileSync(path.join(root, 'site', 'vendor', 'LICENSE-threejs-r128.txt'), 'utf8');
  const model = fs.readFileSync(path.join(root, 'site', 'assets', 'esp32-devkitc-v4.glb'));
  const jsonLength = model.readUInt32LE(12);
  const gltf = JSON.parse(model.subarray(20, 20 + jsonLength).toString('utf8').trim());

  assert.match(html, /src="vendor\/three-r128\.min\.js"/);
  assert.match(html, /src="vendor\/GLTFLoader-r128\.js"/);
  assert.match(html, /src="topology-3d\.js"/);
  assert.match(html, /id="topology-canvas"/);
  assert.doesNotMatch(html, /model-viewer|cdn\.(?:jsdelivr|unpkg)/i);
  assert.match(topology3DSource, /new THREE\.GLTFLoader\(\)/);
  assert.match(topology3DSource, /loader\.load\('assets\/esp32-devkitc-v4\.glb'/);
  assert.match(topology3DSource, /new THREE\.WebGLRenderer/);
  assert.match(topology3DSource, /new THREE\.PerspectiveCamera/);
  assert.match(topology3DSource, /new THREE\.GridHelper/);
  assert.match(topology3DSource, /new THREE\.CatmullRomCurve3/);
  assert.match(topology3DSource, /new THREE\.TubeGeometry/);
  assert.match(topology3DSource, /ResizeObserver/);
  assert.match(topology3DSource, /function draggableIndex\(event\)/);
  assert.match(topology3DSource, /canvas\.addEventListener\('pointerdown', pointerDown\)/);
  assert.match(topology3DSource, /canvas\.addEventListener\('pointermove', pointerMove\)/);
  assert.match(topology3DSource, /componentPositions\[draggingIndex\] = next/);
  assert.match(topology3DSource, /buildOverlays\(\)/);
  assert.match(topology3DSource, /visibleConnections\.forEach/);
  assert.match(topology3DSource, /connectionStart\(part, connection/);
  assert.match(vendorNotes, /three.*0\.128\.0/i);
  assert.match(vendorLicense, /MIT License/);
  assert.match(html, /creativecommons\.org\/publicdomain\/zero\/1\.0/);
  assert.match(attribution, /Innerscene/);
  assert.match(attribution, /CC0 1\.0/);
  assert.ok(gltf.nodes.some(node => node.name === 'ESP32 DevKit board' && node.extras?.license === 'CC0-1.0'));
});

test('dashboard local stylesheets, scripts, and icon all exist', () => {
  const html = fs.readFileSync(path.join(root, 'site', 'index.html'), 'utf8');
  const baseStyles = fs.readFileSync(path.join(root, 'site', 'styles.css'), 'utf8');
  const assets = Array.from(html.matchAll(/(?:href|src)="([^"?#]+\.(?:css|js|svg))"/g), match => match[1]);
  assert.ok(assets.length > 0);
  for (const asset of assets) {
    assert.doesNotMatch(asset, /^https?:/);
    assert.ok(fs.existsSync(path.join(root, 'site', asset)), `missing local asset: ${asset}`);
  }
  assert.match(baseStyles, /\.topology-stage \.rail\{position:absolute/);
  assert.doesNotMatch(baseStyles, /(^|})\.rail\{position:absolute/);
});

test('mobile topology keeps eight component cards within the responsive stage', () => {
  const { api, elements } = dashboard();
  const stage = elements.get('topology-stage');
  const componentHost = elements.get('topology-components');
  stage.clientWidth = 356;
  stage.clientHeight = 620;
  api.state.parts = Array.from({ length: 8 }, (_, i) => ({
    name: `Part ${i + 1}`,
    type: ['I', 'D', 'S', 'B', 'Z', 'O', 'I', 'D'][i],
    arg: i % 2 ? 4 : 60,
    state: 'unknown',
  }));

  api.renderTopology();
  const cards = Array.from(componentHost.innerHTML.matchAll(/style="left:(\d+)px;top:(\d+)px"/g), match => ({
    x: Number(match[1]),
    y: Number(match[2]),
  }));
  assert.equal(cards.length, 8);
  assert.ok(cards.every(({ x, y }) => x >= 0 && x + 155 <= stage.clientWidth && y >= 0 && y + 60 <= stage.clientHeight));
});

test('Three.js view controls call camera zoom and reset APIs', () => {
  const { elements, window } = dashboard();
  elements.get('topology-zoom-in').onclick();
  elements.get('topology-zoom-out').onclick();
  elements.get('topology-reset').onclick();

  assert.deepEqual(window.WireCheck3D.zooms, [1, -1]);
  assert.equal(window.WireCheck3D.resets, 1);
});

test('logic-analyzer fixtures cover ACK, missing address, NACK, and stuck SDA/SCL', () => {
  const { api } = dashboard();
  const fixture = name => fs.readFileSync(path.join(root, 'tests', 'fixtures', name), 'utf8');
  const ack = api.analyzeLogicCapture(fixture('logic_analyzer_ack.csv'));
  assert.equal(ack.state, 'ok');
  assert.deepEqual(Array.from(ack.addresses), [60]);
  assert.equal(ack.acked, 2);
  assert.equal(ack.average_frequency_hz, 100000);

  api.state.parts = [{ name: 'OLED', type: 'I', arg: 60, state: 'unknown' },
    { name: 'BMP', type: 'I', arg: 118, state: 'unknown' }];
  const missing = api.analyzeLogicCapture(fixture('logic_analyzer_missing_address.csv'));
  assert.deepEqual(Array.from(missing.missing), [118]);
  assert.equal(missing.state, 'check');

  const nack = api.analyzeLogicCapture(fixture('logic_analyzer_nack.csv'));
  assert.equal(nack.state, 'fault');
  assert.equal(nack.nacked, 1);
  const sda = api.analyzeLogicCapture(fixture('logic_analyzer_sda_stuck_low.csv'));
  const scl = api.analyzeLogicCapture(fixture('logic_analyzer_scl_stuck_low.csv'));
  assert.equal(sda.line.sda_stuck_low, true);
  assert.equal(scl.line.scl_stuck_low, true);
});

test('browser capture parser rejects malformed values, backward time, and oversized input', () => {
  const { api } = dashboard();
  for (const value of [
    '', 'timestamp,sda,scl\n0,2,1\n', 'timestamp,address,direction,ack\n0,0x3cg,write,ACK\n',
    'timestamp,address,direction,ack,frequency_hz\n0,0x3c,write,ACK,Infinity\n',
    'timestamp,sda,scl\n1,0,1\n0,1,1\n',
    'timestamp,sda,scl\n0,0,1\n\n1,1,1\n',
    JSON.stringify([{ timestamp: true, sda: 1, scl: 1 }]),
  ]) assert.throws(() => api.parseLogicCapture(value));
  assert.throws(() => api.parseLogicCapture('x'.repeat(2 * 1024 * 1024 + 1)), /2 MiB/);
});

test('browser capture numbers use finite decimal syntax and reject undeclared fields', () => {
  const { api } = dashboard();
  assert.equal(api.parseLogicCapture('timestamp,sda,scl\n1e-3,1,1\n')[0].timestamp, 0.001);
  for (const input of [
    'timestamp,sda,scl\n0x10,1,1\n',
    'timestamp,sda,scl,private\n0,1,1,x\n',
    'timestamp,address,direction,ack,frequency_hz\n0,0x3c,write,ACK,0x10\n',
  ]) assert.throws(() => api.parseLogicCapture(input));
  assert.throws(() => api.parseLogicCapture('timestamp,address,direction,ack,frequency_hz\n0,0x3c,write,ACK,100000001\n'));
});

test('sense selectors clear to null and revert invalid values', () => {
  const { api, elements } = dashboard();
  api.state.vcc_sense = 32;
  api.state.gnd_sense = 33;
  api.render();
  elements.get('vcc-sense').onchange({ target: { value: '' } });
  elements.get('gnd-sense').onchange({ target: { value: '' } });
  assert.equal(api.state.vcc_sense, null);
  assert.equal(api.state.gnd_sense, null);
  elements.get('vcc-sense').onchange({ target: { value: '34' } });
  assert.equal(api.state.vcc_sense, null);
  assert.equal(elements.get('vcc-sense').value, '');
});

test('browser component address entry requires a complete hexadecimal value', () => {
  const { api, element } = dashboard();
  element('component-type').value = 'I';
  element('component-name').value = 'Bad address';
  element('component-arg').value = '0x3cg';
  element('add-component').onclick();
  assert.equal(api.state.parts.some(p => p.name === 'Bad address'), false);
  element('component-name').value = 'Valid address';
  element('component-arg').value = '0x7e';
  element('add-component').onclick();
  assert.equal(api.state.parts.at(-1).arg, 126);
});

test('browser project importer rejects extra fields and malformed or multiple JSON fences', () => {
  const { api } = dashboard();
  const valid = { format: 'wirecheck.project', version: 1, board: { sda: 21, scl: 22 },
    components: [{ name: 'OLED', kind: 'i2c', address: '0x3c' }] };
  assert.equal(api.parseProjectArtifact(JSON.stringify(valid)).parts[0].arg, 60);
  for (const doc of [
    { ...valid, unexpected: true },
    { ...valid, board: { ...valid.board, private: 'x' } },
    { ...valid, components: [{ ...valid.components[0], secret: 'x' }] },
    { ...valid, version: true },
  ]) assert.throws(() => api.parseProjectArtifact(JSON.stringify(doc)));
  assert.throws(() => api.parseProjectArtifact('```json\n{"format":\n```'));
  assert.throws(() => api.parseProjectArtifact('```json\n{}\n```\n```json\n{}\n```'));
});

test('dashboard offers buzzer stimulus only and tears down after asynchronous serial-write failure', async () => {
  const { api, elements, window } = dashboard();
  api.state.parts.push({ name: 'Relay', type: 'O', arg: 26, state: 'check' });
  api.render();
  const cards = elements.get('diagnostic-cards').innerHTML;
  assert.equal((cards.match(/data-action="test"/g) || []).length, 2);
  assert.match(cards, /I checked it; it worked/);

  let closed = 0;
  api.state.transport = 'serial';
  api.state.connected = true;
  api.state.serialPort = { async close() { closed += 1; } };
  api.state.serialWriter = { write() { return Promise.reject(new Error('device gone')); }, releaseLock() {} };
  api.sendHardware('C 1 21 22 I:60\n');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(api.state.connected, false);
  assert.equal(api.state.serialPort, null);
  assert.equal(closed, 1);
  assert.ok(api.state.parts.every(part => part.state === 'unknown'));
  assert.match(elements.get('wiring-map').innerHTML, /wire-line unknown/);
  assert.match(elements.get('diagnostic-cards').innerHTML, /state-pill unknown/);
  assert.ok(window.WireCheck3D.updates.at(-1).parts.every(part => part.state === 'unknown'));
});

test('browser project validation blocks case-insensitive duplicates and pin conflicts', () => {
  const { api } = dashboard();
  assert.throws(() => api.validateProject({ sda: 21, scl: 22, vcc_sense: 32, gnd_sense: 33 }, [
    { name: 'Device', type: 'I', arg: 60 }, { name: 'device', type: 'Z', arg: 25 },
  ]));
  assert.throws(() => api.validateProject({ sda: 21, scl: 22, vcc_sense: 32, gnd_sense: 32 }, []));
  api.state.vcc_sense = 32;
  api.state.gnd_sense = 33;
  assert.match(api.command().line, /V:32;G:33/);
  assert.match(api.pinout('json'), /VCC ADC sense/);
  assert.match(api.pinout('csv'), /Ground ADC sense/);
});

test('localStorage saves only versioned project/history state and can be explicitly cleared', () => {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const first = dashboard(storage).api;
  first.state.vcc_sense = 32;
  first.state.gnd_sense = 33;
  first.state.events.push({ at: '2026-01-01T00:00:00.000Z', component: 'OLED', action: 'Added' });
  first.state.events[0].raw_capture = 'private capture';
  first.state.parts[0].wifi_token = 'private token';
  first.persistLocalState();
  const saved = JSON.parse(data.values().next().value);
  assert.equal(saved.schema, 1);
  assert.equal(saved.board.vcc_sense, 32);
  assert.equal(saved.events.length, 1);
  assert.equal(saved.parts[0].wifi_token, undefined);
  assert.equal(saved.events[0].raw_capture, undefined);
  assert.doesNotMatch(JSON.stringify(saved), /token|capture|serial|audio/i);

  const second = dashboard(storage).api;
  assert.equal(second.state.vcc_sense, 32);
  assert.equal(second.state.gnd_sense, 33);
  assert.equal(second.state.events.length, 1);
  second.clearSavedData();
  assert.equal(data.size, 0);
  assert.equal(second.state.vcc_sense, null);
  assert.equal(second.state.events.length, 0);
});

test('localStorage schema mismatch and storage exceptions fail safely', () => {
  const stale = { getItem: () => JSON.stringify({ schema: 99, board: {}, parts: [], events: [] }),
    setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  const { api } = dashboard(stale);
  assert.equal(api.state.sda, 21);
  assert.doesNotThrow(() => api.persistLocalState());
  assert.doesNotThrow(() => api.clearSavedData());
});

test('poisoned localStorage extras are rejected rather than restored', () => {
  const poisoned = { schema: 1, board: { sda: 21, scl: 22 },
    parts: [{ name: 'Secret', type: 'Z', arg: 25, token: 'private' }], events: [] };
  const storage = { getItem: () => JSON.stringify(poisoned), setItem() {}, removeItem() {} };
  const { api } = dashboard(storage);
  assert.equal(api.state.parts.some(p => p.name === 'Secret'), false);
  const eventPoison = { schema: 1, board: { sda: 21, scl: 22 },
    parts: [{ name: 'OLED', type: 'I', arg: 60 }], events: [{ at: '2026-01-01', component: 'OLED', action: 'x', secret: 'private' }] };
  const second = dashboard({ ...storage, getItem: () => JSON.stringify(eventPoison) }).api;
  assert.equal(second.state.events.length, 0);
});
