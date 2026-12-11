# WireCheck: see which connection is not working

WireCheck is a small ESP32 and Python system for checking electronics wiring. It can use real readings from an ESP32 or safe simulated readings on a laptop. The dashboard shows the state of every component and gives a likely reason when a connection needs attention.

## Run the dashboard

```bash
pip install -r requirements.txt
streamlit run app.py
```

Open the local address printed by Streamlit. Add components in the sidebar. They are saved in `components.json`. Start with **Simulator** if you do not have the ESP32 connected.

## The dashboard tabs

- **Live wiring** shows cards and a 2D wiring overview. It refreshes once each second.
- **3D wiring** shows the ESP32, shared power and I²C rails, component nodes, and every diagnosed connection. Drag to rotate, scroll to zoom, and hover over a wire for its name and state.
- **Pre-deployment test** runs a 10-second check for components that can be switched or pressed.
- **History and report** stores events and lets you download JSON and CSV files.

The 3D view is a logical wiring map. It explains which signals the software is checking. It is not a camera image and it does not claim that wires have an exact physical breadboard position. Green means OK, red means a fault, amber means the user should check it, and grey means the board has not supplied enough information.

## How the software works, step by step

1. You choose a component type, name, address or GPIO pin in the sidebar.
2. The Python app checks the project file before using it. This prevents invalid pins, duplicate names, and unsafe values from breaking the dashboard.
3. `station.py` selects either the simulator, USB serial, or authenticated Wi-Fi transport.
4. The ESP32 reads the bus and component pins. It sends structured telemetry back to Python.
5. `rules.py` checks the readings. For example, an I²C check looks for open-drain bus evidence, device replies, swapped SDA/SCL lines, and the expected address.
6. The app converts each result into a simple state: OK, fault, check, or unknown.
7. Both the 2D and 3D figures use that same state. This prevents the picture and the diagnostic cards from disagreeing.
8. Events and tests are stored in SQLite so that the report tab can show what happened later.

## How to use simulation

1. Start the app with **Simulator** selected.
2. Add one or more components.
3. Use the **Simulate faults** controls in the sidebar.
4. Open **Live wiring** to read the cards or **3D wiring** to see the affected connections change colour.
5. Switch a component back to its working simulation state to see the dashboard recover.

Simulation is useful before wiring hardware. It tests the user interface and the diagnosis messages. It does not prove that a real jumper, sensor, or power supply is correct.

## Hardware setup, step by step

1. Use an ESP32 Dev Module and connect its ground to the ground of every attached module.
2. Use 3.3 V signals only. A 5 V output can damage an ESP32 input.
3. Connect the I²C devices to the configured SDA and SCL pins. I²C uses shared, bidirectional, open-drain lines, so the bus needs suitable pull-up resistors.
4. Connect DHT11 or DHT22 data to a supported GPIO and use the correct power and ground connections.
5. Connect signal sensors only to the supported analogue pins. Connect buttons so their pressed and released states are clear.
6. Connect buzzers, LEDs, and relays through suitable driver modules. Do not drive a motor or bare relay coil directly from an ESP32 pin.
7. Check the component type and pin in the sidebar before reading the result.
8. Pull one wire at a time during a controlled test. Record whether WireCheck reports the expected change.

## Firmware

1. Install Arduino IDE and the `esp32` board package by Espressif. Select **ESP32 Dev Module (classic ESP32)**.
2. Open `firmware/wirecheck_i2c/wirecheck_i2c.ino`.
3. USB serial works without Wi-Fi credentials. Upload the firmware once for serial mode.
4. For Wi-Fi, copy `firmware/wirecheck_i2c/wirecheck_secrets.h.example` to `wirecheck_secrets.h`. Set the hotspot name, password, and a long random `WIRECHECK_AUTH_TOKEN`.
5. Do not commit `wirecheck_secrets.h`; Git ignores it.
6. Set the same token in the laptop environment:

```bash
WIRECHECK_WIFI_TOKEN=<same-token> streamlit run app.py
```

7. Upload the firmware, then choose the COM port. Close Serial Monitor first. For wireless use, choose **Wi-Fi (over the air)**.
8. For Wi-Fi, allow Python through the firewall on UDP port 4210. Commands use HMAC-SHA256 authentication and a monotonic nonce, so an old captured command cannot simply be replayed.

Arduino CLI and PlatformIO were not available during the last project check, so ESP32 compilation still needs to be verified on a machine with the board package installed.

## What each component can tell you

| Type | How it is checked | Limit |
|---|---|---|
| I²C | Bus evidence, swapped lines, address, and device reply | LOW/release results are evidence, not proof of one loose wire |
| DHT11/22 | A valid 40-bit frame and checksum | The software cannot identify one exact DHT wire from a bad reading |
| Signal sensor | Whether anything drives the input | A bare LM35 or high-resistance divider can look disconnected |
| Button | You press it | This confirms the signal path, not every power connection |
| Buzzer, LED, relay | The board switches it and you confirm the result | These are not monitored continuously afterward |

All I²C devices share one SDA/SCL pair. WireCheck reports the likely cause and the evidence it observed. It cannot prove an arbitrary VCC, GND, or individual jumper fault.

## Tests

```bash
python -m unittest discover tests
python -m py_compile app.py station.py rules.py
```

## Microphone buzzer identification

Each Live wiring buzzer card retains **Test**, **It worked**, and **Nothing happened**, and adds **Identify buzzer type with microphone**. Microphone permission is requested only after that explicit click. The ESP32 probe provides a room-noise baseline, steady HIGH drive, and 660 Hz, 1250 Hz, and 2400 Hz tone intervals, then restores the buzzer GPIO to `INPUT`.

The browser performs Web Audio analysis locally and sends only timestamped RMS, peak-frequency, and commanded-tone features. Raw microphone samples are never uploaded, saved, written to SQLite, placed in history, or committed. The diagnostic reports exactly **likely active**, **likely passive**, or **inconclusive**, with sound detection and confidence. It is additional evidence; the manual confirmation controls remain authoritative.

## Safe GPIO-pair screening

The **Pre-deployment test** tab always provides GPIO-pair screening, even with no configured components. It excludes SDA, SCL, and every GPIO assigned to a non-I²C component, and requires two distinct supported free pins. Both pins must be unused and disconnected from external loads.

This is a weak-pull screening test, not a resistance measurement, Kelvin continuity test, or general-purpose method for locating arbitrary shorts elsewhere in a circuit. The ESP32 uses weak pull-up and pull-down input modes in both directions, never drives opposing output levels, and restores both pins to `INPUT`. Results are likely connected/shorted, no short detected, or inconclusive with an agreement percentage. Older telemetry without `gpio_pair` remains accepted; malformed telemetry is rejected.

## Pinout exports and 3D board model

The sidebar's **Export pinout** panel downloads the current supported GPIO map and configured roles as Markdown (`wirecheck_pinout.md`), JSON (`wirecheck_pinout.json`), or CSV (`wirecheck_pinout.csv`). These are generated on demand and are not saved to the repository.

The 3D wiring tab uses `assets/esp32-devkit-board.glb`, an unbranded ESP32 DevKit board model from [Innerscene](https://www.innerscene.com/tools/library/3d-parts/esp32-devkit-board-bef73658). It is released to the public domain under CC0 and is included for visualization only; the logical wiring schematic remains the diagnostic source of truth.

## Verification

```bash
.venv/bin/python -m unittest discover tests -v
.venv/bin/python -m py_compile app.py station.py rules.py audio_detection.py buzzer_audio.py tests/test_all.py
```

To validate the component JavaScript, extract the inline script from `buzzer_audio_component/index.html` to `/tmp/wirecheck_buzzer_audio_component.js` and run `node --check /tmp/wirecheck_buzzer_audio_component.js`. Arduino CLI and PlatformIO were not available during the last check, so ESP32 compilation and physical audio/GPIO validation remain pending on hardware with the Espressif board package installed. Local `.venv/`, Python caches, databases, `components.json`, and `wirecheck_secrets.h` are ignored and must not be committed.

## AI-generated project import

After generating ESP32 or electronics code, an AI can produce a `wirecheck.project.json` artifact using the bundled `wirecheck-diagram-import` skill. In the sidebar, open **Import AI-generated wiring** and upload the JSON file, or a Markdown/text file containing one fenced JSON artifact. WireCheck validates the board pins, component types, GPIO conflicts, names, and I²C addresses before replacing the current project.

A valid import feeds the existing Live wiring cards, 2D wiring overview, 3D wiring view, pre-deployment GPIO-pair exclusions, pinout exports, and reports. The artifact is a logical wiring map; it does not contain source code, credentials, raw microphone data, resistance measurements, or claims that I²C proves VCC/GND continuity.
