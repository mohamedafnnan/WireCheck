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
