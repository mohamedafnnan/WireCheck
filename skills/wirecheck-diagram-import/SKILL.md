---
name: wirecheck-diagram-import
description: Generate a strict WireCheck project artifact from an AI-designed electronics project so the WireCheck dashboard can import it and render its wiring diagrams, 3D view, pinout, and diagnostics. Use after generating or revising ESP32/electronics code when the user wants the design loaded into WireCheck.
---

# WireCheck Diagram Import

## Purpose

Use this skill when an AI has generated electronics/ESP32 code and the user wants the resulting component map to appear in WireCheck. Keep code generation unchanged; produce one additional machine-readable artifact that describes the board pins and components. Do not make the dashboard infer a circuit from prose or source-code guesses.

## Workflow

1. Finish or inspect the requested code first.
2. Extract only the configured classic-ESP32 I²C pins and components that WireCheck can represent: `i2c`, `dht`, `sensor`, `button`, `buzzer`, and `led_or_relay`.
3. Emit exactly one canonical JSON object using the schema in `references/schema.json`. Use `format: "wirecheck.project"` and `version: 1`.
4. Use decimal GPIO numbers and either decimal or `0x`-prefixed I²C addresses. Preserve the component names used in the code.
5. Validate that SDA/SCL are supported and distinct, every non-I²C GPIO is supported and unique, I²C addresses are 1–126 and unique, and no component GPIO overlaps SDA/SCL.
6. Save the object as `wirecheck.project.json`. If explaining the result in Markdown or text, put the same object in one fenced `json` block and do not alter the keys or values.
7. Tell the user to upload the artifact in WireCheck’s sidebar under **Import AI-generated wiring**. The dashboard then validates it and reuses its existing live cards, 2D diagram, 3D diagram, GPIO-pair exclusions, pinout exports, and reports.

## Canonical output

Return the artifact separately from source code. Do not put Python, Arduino, JavaScript, Mermaid, SVG, screenshots, credentials, Wi-Fi tokens, raw microphone data, or arbitrary electrical claims inside it. Optional descriptive fields may be omitted; the importer uses only the canonical fields below.

```json
{
  "format": "wirecheck.project",
  "version": 1,
  "board": {"sda": 21, "scl": 22},
  "components": [
    {"name": "OLED", "kind": "i2c", "address": "0x3c"},
    {"name": "Buzzer", "kind": "buzzer", "gpio": 25}
  ]
}
```

## Mapping rules

Map `i2c` to an I²C device, `dht` to DHT11/DHT22, `sensor` to a signal sensor, `button` to a button/switch, `buzzer` to a buzzer, and `led_or_relay` to an LED/relay module. Use `address` only for I²C components. Use `gpio` for all other components. Never invent a GPIO to fill a missing value; report the missing design decision instead.

If the generated code has unsupported hardware or a connection that cannot be represented as a WireCheck component, leave it out of `components` and mention it in the natural-language explanation. Do not claim that a successful I²C response proves VCC/GND continuity. The imported artifact describes a logical wiring map, not a physical breadboard image or a resistance measurement.

## Validation

Before delivery, run the bundled validator when available:

```bash
python scripts/validate_wirecheck.py wirecheck.project.json
```

Reject the artifact if validation fails. Prefer a clear error over silently repairing pins, names, addresses, or component types.
