# Verification record

**Updated:** 2026-12-12 (Asia/Kolkata)

## Tested code

The implementation was tested and deployed from commit `052cc0301a6377c893aafccc509bde555e67a9d0` on `main`. The verification-record follow-up contains documentation only.

## Local checks

Completed in the recovered checkout with Python 3.12.3:

- Python unit suite: 22 tests passed with `python -m unittest discover tests -v`.
- Required Python `py_compile` list passed.
- Browser JavaScript syntax check passed; browser regression suite passed with 17 tests.
- The canonical project example validated. Temporary variants with an extra top-level field and boolean `version` were rejected.
- `git diff --check` passed.
- Pages packaging rehearsal passed. The tracked dashboard index is byte-identical to `site/index.html`; firmware packaging and local Three.js r128, matching GLTFLoader r128, and GLB assets were present.
- PlatformIO Core 6.1.18 build passed for `esp32dev` with `espressif32@6.9.0` (Arduino-ESP32 2.0.17). The reported image size was 378,533 / 1,310,720 bytes flash (28.9%) and 27,660 / 327,680 bytes RAM (8.4%). This confirms compilation only, not electrical behavior.

## GitHub Actions and live Pages

The [successful Pages workflow run](https://github.com/mohamedafnnan/WireCheck/actions/runs/48895252106) built and deployed commit `052cc0301a6377c893aafccc509bde555e67a9d0`. Test, firmware-build, site-build, pages-upload, and deploy jobs all succeeded.

On 2026-12-12, the public [WireCheck dashboard](https://mohamedafnnan.github.io/WireCheck/) and the following assets returned HTTP 200: `app.js`, `firmware/wirecheck_i2c.ino`, `vendor/three-r128.min.js`, `vendor/GLTFLoader-r128.js`, and `assets/esp32-devkitc-v4.glb`. The downloaded contents matched their checked-in sources byte for byte.

## Physical validation

No physical ESP32 or electrical bench tests have been conducted. The repository documents intended isolated, disconnected, current-limited 3.3 V experiments only. Software telemetry, simulation, I²C acknowledgements, GPIO screening, weak-pull ground sensing, and analyzer captures are evidence limited to their probe points. They do not establish milliohm continuity, protective-earth or safety-ground integrity, exact resistance, or the integrity of one physical jumper. See [`measurement-method.md`](measurement-method.md) and [`measurement-source-notes.md`](measurement-source-notes.md).
