const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const firmware = fs.readdirSync(path.join(root, 'firmware'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => path.join(root, 'firmware', entry.name, `${entry.name}.ino`))
  .filter(file => fs.existsSync(file));

test('every ESP32 firmware variant keeps telemetry fields ordered and supports OLED testing', () => {
  assert.equal(firmware.length, 5);
  for (const file of firmware) {
    const source = fs.readFileSync(file, 'utf8');
    assert.match(source, /\\"cfg\\":%ld,\\"sda\\":%d,\\"scl\\":%d/);
    assert.match(source, /configId,\s*sdaPin, sclPin,\s*found\.c_str\(\)/s, file);
    assert.doesNotMatch(source, /configId,\s*sdaProbe\.releasedHigh, sclProbe\.releasedHigh,\s*found\.c_str\(\)/s, file);
    assert.match(source, /void oledTestPattern\(int address\)/, file);
    assert.match(source, /if \(parts\[index\]\.type == 'I'\)/, file);
    assert.match(source, /if \(address != 0x3C && address != 0x3D\)/, file);
    assert.match(source, /parseSimpleCommand\(line, 'T', index, nullptr\)/, file);
  }
});
