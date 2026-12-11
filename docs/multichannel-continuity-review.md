# Multi-channel continuity tester review

This note records the useful engineering guidance from the attached *Wireless-Enabled Multi-Channel Continuity Tester* concept report and how it applies to WireCheck.

## Adopted guidance

- Keep the electrical test wired and low-voltage. Wireless communication is for control, telemetry, and reporting; it cannot prove a conductor is continuous.
- Require a disconnected, unpowered harness with access to both ends before any future continuity scan.
- Use a stored expected wiring map. A scan must compare the complete observed connection pattern with the expected map, not merely report that each wire reaches some endpoint.
- Treat open circuits, shorts, misconnections, and missing expected connections as different outcomes.
- Use a current-limited stimulus and input protection. The existing GPIO-pair feature remains a weak-pull screening test, not a resistance measurement or a certified continuity tester.
- Develop in stages: one channel, 4–8 channels, 16–32 channels, then larger modular fixtures after repeatability is demonstrated.

The current AI-import artifact is a useful first version of the stored logical map for configured components. It is not yet a harness endpoint map and must not be presented as a 50–100-channel continuity scan.

## Deliberately deferred

A full harness tester should not be implemented by simply adding many GPIOs or connecting several multiplexers together. Before firmware work, the design needs:

1. A defined two-fixture connector pinout for both harness ends.
2. A drive-side and sense-side switching topology that prevents sneak paths between channels.
3. Current limits, input clamps, default-safe switch states, and fault behavior on unplugged or miswired fixtures.
4. A measurement method and thresholds validated against contact resistance, leakage, noise, and connector variation.
5. A protocol for an expected endpoint map and a complete observed connection matrix.
6. Bench validation with known-good, open, shorted, and deliberately miswired harnesses.

BLE is not being added solely from the report. WireCheck already has USB serial and HMAC-SHA256/monotonic-nonce Wi-Fi transport; introducing a second wireless transport should follow a separate security and interoperability design.

## Safety boundary

Do not connect the current project or a future prototype to mains, energized industrial equipment, unknown circuits, or a harness still connected to another power source. Continuity testing does not replace insulation-resistance or dielectric-withstand testing and does not establish VCC or GND continuity by itself. Physical fixtures, protection, and supervision by a qualified person are required for industrial use.

## Report-derived future roadmap

- Add a versioned harness endpoint-map format separate from the component project format.
- Add simulated matrix fixtures before hardware scanning.
- Add per-wire PASS/OPEN/SHORT/MISWIRE results and an overall PASS/FAIL report only after the measurement model is defined.
- Add repeatability and fault-injection tests for channel selection and connector contact quality.
- Consider modular switching boards for larger channel counts after the small prototype is validated.
- Generate PDF/CSV harness reports only when the underlying measurements and expected map are trustworthy.

## Source

This review is based on the user-provided PDF, *Wireless-Enabled Multi-Channel Continuity Tester: For 50–100+ Wire Harnesses*, especially its sections on working principle, protected measurement, fault detection, limitations, safety, staged development, and future scope. The report itself cites the following further reading:

- Associated Research: <https://www.arisafety.com/articles/electrical-safety-testing-for-cable-wire-harness>
- Erizm Arduwire: <https://github.com/Erizm/arduwire>
- Texas Instruments CD74HC4067: <https://www.ti.com/product/CD74HC4067>
