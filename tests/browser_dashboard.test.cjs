const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(root, 'site', 'app.js'), 'utf8');
const topology3DSource = fs.readFileSync(path.join(root, 'site', 'topology-3d.js'), 'utf8');

function dashboard() {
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
  const sandbox = {
    document,
    window,
    navigator: {},
    structuredClone,
    TextEncoder,
    TextDecoder,
    WebSocket: { OPEN: 1 },
    fetch: async () => ({ text: async () => '' }),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
    alert() {},
  };
  vm.runInNewContext(`${appSource}\nglobalThis.__wirecheck = { state, applyTelemetry, renderTopology, command, analyzeLogicCapture };`, sandbox);
  return { api: sandbox.__wirecheck, elements, window };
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
  assert.deepEqual(window.WireCheck3D.updates.at(-1).pins, { sda: 23, scl: 22 });
  assert.equal(window.WireCheck3D.updates.at(-1).parts[0].state, 'fault');

  api.state.parts.push({ name: 'Second', type: 'D', arg: 4, state: 'check' });
  assert.doesNotThrow(() => api.renderTopology());
  assert.match(componentHost.innerHTML, /Second/);
  assert.match(componentHost.innerHTML, /topology-component check/);
  assert.equal(window.WireCheck3D.updates.at(-1).parts.length, 2);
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
  assert.match(vendorNotes, /three.*0\.128\.0/i);
  assert.match(vendorLicense, /MIT License/);
  assert.match(html, /creativecommons\.org\/publicdomain\/zero\/1\.0/);
  assert.match(attribution, /Innerscene/);
  assert.match(attribution, /CC0 1\.0/);
  assert.ok(gltf.nodes.some(node => node.name === 'ESP32 DevKit board' && node.extras?.license === 'CC0-1.0'));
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

test('logic-analyzer capture summarizes hexadecimal I2C addresses and ACKs', () => {
  const { api } = dashboard();
  const result = api.analyzeLogicCapture(JSON.stringify([
    { timestamp: 0, address: '0x3c', direction: 'write', ack: true },
    { timestamp: 1, address: '0x3c', direction: 'read', ack: true },
  ]));
  assert.equal(result.state, 'ok');
  assert.deepEqual(Array.from(result.addresses), [60]);
  assert.equal(result.acked, 2);
  assert.equal(result.nacked, 0);
});
