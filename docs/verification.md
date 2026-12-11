# Verification record

**Updated:** 2026-12-12 (Asia/Kolkata)

## Scope and evidence

This record distinguishes software and compilation evidence from electrical validation. No physical ESP32 bench validation has been performed. The documented electrical limits and evidence boundaries are in [`measurement-method.md`](measurement-method.md); source scope is recorded in [`measurement-source-notes.md`](measurement-source-notes.md).

## Local checks

Completed in the recovered checkout on branch `main`:

- Python 3.12.3 unit suite: 22 tests passed with `python -m unittest discover tests -v`.
- Required Python `py_compile` list passed.
- Browser JavaScript syntax check passed; browser regression suite passed with 17 tests.
- The canonical project example validated. Temporary variants with an extra top-level field and boolean `version` were rejected.
- `git diff --check` passed.
- Pages packaging rehearsal passed: the tracked dashboard index is byte-identical to `site/index.html`; the firmware asset copy and local Three.js r128, matching GLTFLoader r128, and GLB assets were present.
- PlatformIO Core 6.1.18 build passed for `esp32dev` with `espressif32@6.9.0` (Arduino-ESP32 2.0.17). The reported image size was 378,533 / 1,310,720 bytes flash (28.9%) and 27,660 / 327,680 bytes RAM (8.4%). This confirms compilation only, not electrical behavior.

The commands are listed in the repository README and workflow. Local check logs were generated during this session; the tracked facts above are the results relevant to this checkout.

## Deployment status

The GitHub Actions run, deployed Pages version, HTTP checks, and verified source commit are pending. This record will be updated after the push and successful deployment; no published version is claimed here.

## Physical validation

No physical ESP32 or electrical bench tests have been conducted. The repository documents intended isolated, disconnected, current-limited 3.3 V experiments only. Software telemetry, simulation, I²C acknowledgements, GPIO screening, weak-pull ground sensing, and analyzer captures are evidence limited to their probe points; none establishes milliohm continuity, protective-earth or safety-ground integrity, exact resistance, or the integrity of one physical jumper.
