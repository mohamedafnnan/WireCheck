const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'site', 'app.js'), 'utf8');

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
  const sandbox = {
    document,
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
  vm.runInNewContext(`${appSource}\nglobalThis.__wirecheck = { state, applyTelemetry, renderTopology, command };`, sandbox);
  return { api: sandbox.__wirecheck, elements };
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

test('logical topology renders safely with zero, one, and multiple components', () => {
  const { api, elements } = dashboard();
  const componentHost = elements.get('topology-components');
  const svg = elements.get('topology-svg');

  api.state.parts = [];
  assert.doesNotThrow(() => api.renderTopology());
  assert.equal(componentHost.innerHTML, '');
  assert.equal((svg.innerHTML.match(/class="topology-wire ok"/g) || []).length, 2);

  api.state.parts = [{ name: 'Only', type: 'I', arg: 60, state: 'fault' }];
  assert.doesNotThrow(() => api.renderTopology());
  assert.match(componentHost.innerHTML, /Only/);
  assert.match(svg.innerHTML, /class="topology-wire fault"/);

  api.state.parts.push({ name: 'Second', type: 'D', arg: 4, state: 'check' });
  assert.doesNotThrow(() => api.renderTopology());
  assert.match(componentHost.innerHTML, /Second/);
  assert.match(svg.innerHTML, /class="topology-wire check"/);
});

test('3D board uses the local CC0 GLB and self-hosted licensed viewer', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'site', 'index.html'), 'utf8');
  const attribution = fs.readFileSync(path.join(root, 'site', 'assets', 'README.md'), 'utf8');
  const model = fs.readFileSync(path.join(root, 'site', 'assets', 'esp32-devkitc-v4.glb'));
  const jsonLength = model.readUInt32LE(12);
  const gltf = JSON.parse(model.subarray(20, 20 + jsonLength).toString('utf8').trim());

  assert.match(html, /src="assets\/esp32-devkitc-v4\.glb"/);
  assert.match(html, /src="vendor\/model-viewer-4\.4\.0\.min\.js"/);
  assert.match(html, /camera-controls/);
  assert.match(html, /creativecommons\.org\/publicdomain\/zero\/1\.0/);
  assert.match(attribution, /Innerscene/);
  assert.match(attribution, /CC0 1\.0/);
  assert.ok(gltf.nodes.some(node => node.name === 'ESP32 DevKit board' && node.extras?.license === 'CC0-1.0'));
});

test('mobile topology keeps eight component cards within the responsive stage', () => {
  const { api, elements } = dashboard();
  const stage = elements.get('topology-stage');
  const componentHost = elements.get('topology-components');
  const svg = elements.get('topology-svg');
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
  assert.equal(svg.viewBox, '0 0 356 620');
});

test('Reset view restores the model camera and full workspace scale', () => {
  const { api, elements } = dashboard();
  elements.get('topology-zoom-in').onclick();
  elements.get('topology-reset').onclick();
  const model = elements.get('esp32-model');

  assert.equal(elements.get('topology-scene').style.transform, 'translate(0px,0px) scale(1)');
  assert.equal(model['camera-orbit'], '35deg 72deg 90%');
  assert.equal(model['camera-target'], 'auto auto auto');
  assert.equal(model['field-of-view'], '30deg');
});
