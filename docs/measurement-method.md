# VCC measurement and ground-path evidence

WireCheck reports optional, low-voltage evidence from the ESP32 ADC. It does not test wire resistance or certify an electrical ground. Use it only with a disconnected and isolated bench setup. Wire the circuit with power off, then energize only the isolated, current-limited 3.3 V test setup.

![Safe WireCheck 3.3 V wiring diagram](wirecheck-safe-wiring.png)

The diagram shows one valid pin assignment: VCC sense on GPIO32 and ground sense on GPIO33. Swap those two ADC pins if needed. Keep both separate from SDA, SCL, component GPIOs, and each other. The dashboard rejects conflicting assignments.

## VCC divider and conversion

Connect the remote 3.3 V rail to a 100 kΩ high-side resistor. Connect its other end to the ADC node. Connect a 33 kΩ low-side resistor from that node to common GND. Connect the node to GPIO32 or GPIO33. The ESP32 ground and the module ground must share the intended common return. Use the divider only on the isolated 3.3 V rail.

The divider ratio is 133/33, or about 4.03:1. A 3.3 V rail produces about 0.82 V at the ADC. WireCheck reconstructs the rail with:

```text
remote_VCC = ADC_voltage × (100 kΩ + 33 kΩ) / 33 kΩ
           = ADC_voltage × 133/33
```

The firmware selects 11 dB ADC attenuation and takes nine calibrated millivolt readings. It reports their median and the short-window sample spread. Python also tracks the range across recent board samples. A spread above 100 mV is labeled `unstable` while the reconstructed rail remains within the low/high thresholds.

The default states are `low` below 2.8 V, `ok` from 2.8 V through 3.6 V, and `high` above 3.6 V. `unstable` indicates observed variation in the recent samples. `unknown` means the divider is not configured or no valid telemetry is available. These are software thresholds, not supply specifications.

Resistor tolerance changes the divider ratio. Prefer matched 1% resistors or measure the actual values when evaluating readings. ESP32 ADC attenuation and calibration vary by chip. Board noise, ADC nonlinearity, wiring, contact quality, grounding, and sample timing also affect the result. Treat the displayed value as an estimate, not a calibrated bench-meter reading. Never connect 5 V directly to an ESP32 ADC. Do not use an ADC divider as a power source.

As an optional noise-mitigation experiment, place a 100 nF capacitor from the ADC node to common GND. Power off before changing the wiring. The capacitor can change settling behavior and does not calibrate the divider or ADC.

WireCheck does not compare idle and loaded voltage, actuate arbitrary relay/sensor loads, record brownout or reset history, or measure high-frequency supply ripple. Its median and sample-spread values describe only the readings collected by this firmware.

## Ground-path presence sense

Configure a second, distinct GPIO32 or GPIO33 as ground sense. Connect that ADC pin to the remote module's ground node in the same isolated low-voltage setup. The remote ground node also joins the intended common return. The firmware briefly samples that node with the ESP32 internal weak pull-up, then restores the GPIO to input mode. This is weak-pull ground-path presence evidence only. It does not identify or test one physical conductor. Do not disconnect the shared reference or use this as a test of an absent ESP32 ground reference; software cannot reliably diagnose that condition.

A reading at or below 300 mV is labeled `ok` (presence evidence). A reading at or above 1200 mV is labeled `open` (weak-pull voltage evidence). Values between those thresholds are `check`. An unconfigured pin or unavailable telemetry is `unknown`. The labels do not measure resistance or establish the condition of a particular conductor or safety-ground system.

## Safe test boundary

Disconnect the test circuit from other equipment and power sources while wiring. Test only an isolated, current-limited 3.3 V low-voltage setup. Never connect WireCheck to mains, energized equipment, automotive high-energy circuits, unknown circuits, or protective-earth verification. Never apply 5 V to an ESP32 ADC. Do not power a circuit from analyzer probes or connect two GPIO outputs against each other. Leave arbitrary relays and sensor loads disconnected; WireCheck does not switch LED/relay outputs.

For I²C capture analysis, connect compatible logic-analyzer inputs in parallel with SDA and SCL and connect analyzer ground to the circuit ground. Select a 3.3 V logic threshold. Keep power off while attaching probes. The analyzer must not power the circuit.

## Logic-analyzer evidence

The importer accepts decoded transaction JSON/CSV with a timestamp, 7-bit address, direction, ACK/NACK, and optional `frequency_hz`. It also accepts sampled CSV with timestamp, SDA, and SCL digital states. Timestamps are finite, non-negative, and nondecreasing; digital values must represent 0 or 1. The parser rejects malformed, empty, oversized, and out-of-range inputs. CSV fields follow quoted-field rules.

WireCheck summarizes ACK/NACK counts, observed, missing, and unexpected addresses, decoded frequency where supplied, idle levels, line transitions, stuck-low indicators, and estimated START/STOP-like edges and clock rate from samples. Sample-derived waveform values are estimates; a capture may not contain enough time resolution to identify every edge or clock period.

These results show protocol behavior at the probe point. Bus activity does not prove VCC voltage, ground-path presence, an individual jumper's integrity, ground resistance, or supply behavior under load.

## Low-resistance measurement boundary

WireCheck does not implement milliohm or other low-resistance continuity measurement. That method requires controlled current injection and separate voltage-sense leads in a Kelvin arrangement. Do not interpret GPIO-pair screening or ground-presence sensing as a resistance test.

## Sources

Espressif's [Arduino-ESP32 ADC API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/adc.html), [ESP-IDF ADC documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/index.html), and [ADC calibration documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/adc_calibration.html) describe ADC conversion, attenuation, calibration, chip variation, and sampling considerations. They do not certify WireCheck accuracy. See [measurement source notes](measurement-source-notes.md) for the scope of other reviewed references.
