# WireCheck: see which connection is not working

WireCheck is a small ESP32 and Python system for checking electronics wiring. It can use real readings from an ESP32 or safe simulated readings on a laptop. The dashboard shows the state of every component and gives a likely reason when a connection needs attention.

Open the public [WireCheck browser dashboard](https://mohamedafnnan.github.io/WireCheck/) to use the same five-tab workflow: Live wiring, 3D wiring, Pre-deployment test, History and report, and Firmware code. It supports Simulator mode, direct USB hardware through Web Serial, and authenticated Wi-Fi hardware through the optional localhost bridge.

## Run the dashboard

After setup, open the local web address printed by Streamlit. Add components in the sidebar. Start with **Simulator** if you do not have an ESP32 connected.

## The dashboard tabs

- **Live wiring** shows cards and a 2D wiring overview. It refreshes once each second.
- **3D wiring in the browser dashboard** uses a Three.js scene to display the ESP32-DevKitC V4 CAD model, generated component meshes, and one independently rendered curved wire for every relevant catalog connection. Drag a component mesh to move it around the board; all of its logical wires redraw while it moves. Each wire uses the component’s current evidence color, so the complete connection set lights up together as OK, fault, check, or unknown; this remains component-level evidence rather than proof of an individual physical conductor. Drag empty space to orbit, use Shift+drag or right-drag to pan, and scroll or pinch to zoom. Use **+**, **−**, or **Reset view** to adjust the camera.
- **Pre-deployment test** monitors self-checking components for 10 seconds. LED and relay outputs require manual confirmation and are never switched by the test.
- **History and report** stores events and lets you download JSON and CSV files. Hardware telemetry records per-component connection successes, failures, and results that need checking; repeated unchanged readings are not duplicated.
- **Firmware code** shows the actual ESP32 `.ino` file. Click the copy button on the code box, or download the file for Arduino IDE.

The 3D view uses a representative CAD model and logical overlays. Green means OK, red means a fault, amber means check, and grey means the board has not supplied enough information. The model is not the user’s exact board revision, and the overlays do not show real wire locations or physical measurements.

## How the software works, step by step

1. You choose a component type, name, address or GPIO pin in the sidebar.
2. The Python app checks the project file before using it. This prevents invalid pins, duplicate names, and unsafe values from breaking the dashboard.
3. `station.py` selects either the simulator, USB serial, or authenticated Wi-Fi transport.
4. The ESP32 reads the bus and component pins. It sends structured telemetry back to Python.
5. `rules.py` checks the readings. For example, an I²C check looks for open-drain bus evidence, device replies, swapped SDA/SCL lines, and the expected address.
6. The app converts each result into a simple state: OK, fault, check, or unknown.
7. Both the 2D and 3D figures use that same state. This prevents the picture and the diagnostic cards from disagreeing.
8. Connection results, user confirmations, and tests are recorded as history events so that the report tab can show what happened later. Streamlit stores these events in SQLite; the browser dashboard keeps its local history on that device.

## How to use simulation

1. Start the app with **Simulator** selected.
2. Add one or more components.
3. Use the **Simulate faults** controls in the sidebar.
4. Open **Live wiring** to read the cards or **3D wiring** to see the affected connections change colour.
5. Switch a component back to its working simulation state to see the dashboard recover.

Simulation is useful before wiring hardware. It tests the user interface and the diagnosis messages. It does not prove that a real jumper, sensor, or power supply is correct.

## Hardware setup and safety boundary

Use WireCheck only in an isolated, disconnected, current-limited 3.3 V bench setup. Power the test circuit off while wiring. The remote rail must not exceed 3.3 V. Never connect WireCheck to mains, energized equipment, automotive high-energy circuits, unknown circuits, or protective-earth/safety-ground verification.

Connect the test-supply negative, remote-module GND, and ESP32 GND to the intended common return. Use 3.3 V-compatible I²C signals with suitable pull-ups. Assign distinct supported pins for SDA, SCL, each component, and each optional rail input. Do not connect two GPIO outputs against each other. Never put 5 V directly on an ESP32 ADC, power a target through analyzer probes, or drive a bare relay coil or motor from an ESP32 pin.

WireCheck can test a configured buzzer stimulus. LED/relay controls are not switched by this firmware; use manual confirmation only. Keep arbitrary loads disconnected. The browser simulator tests interface and diagnosis behavior, not physical wiring. The Streamlit app can use USB or authenticated Wi-Fi telemetry from a connected board; those readings still do not prove a particular jumper or safety ground.

### Optional VCC and ground-path evidence

For VCC, connect remote 3.3 V through a **100 kΩ high-side resistor** to the ADC node. Connect a **33 kΩ low-side resistor** from the node to common GND. Connect the node to GPIO32 or GPIO33. Reconstructed voltage is `ADC_voltage × (100 kΩ + 33 kΩ) / 33 kΩ`, or `ADC_voltage × 133/33`. Use the other ADC pin for ground sensing. The firmware uses calibrated ADC millivolts and a median of nine samples; it reports `low` below 2.8 V, `ok` from 2.8 V through 3.6 V, `high` above 3.6 V, and `unstable` only when an otherwise in-range reading has a sample spread above 100 mV. A missing or invalid reading is `unknown`.

VCC is a voltage estimate. Resistor tolerance, ESP32 ADC attenuation and calibration, noise, wiring, contacts, and grounding affect accuracy. An optional 100 nF capacitor from the ADC node to common GND is a noise-mitigation experiment, not a calibration step. The software does not compare idle and loaded supply voltage, record brownouts/resets, or detect high-frequency ripple. Ground sensing uses an ESP32 weak pull-up and reports `ok`/present, `open`, `check`, or `unknown` as weak-pull presence evidence only. It cannot reliably diagnose an absent ESP32 ground reference. It does not measure resistance. Milliohm testing needs controlled current and separate Kelvin voltage-sense leads. See the measurement method and safe wiring diagram.

## Firmware

1. Install Arduino IDE and Espressif's `esp32` board package version **3.3.12** (Arduino-ESP32 Core 3.x). Select **ESP32 Dev Module (classic ESP32)**.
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

To build the classic ESP32 Dev Module firmware with the pinned PlatformIO toolchain, run:

```bash
.venv/bin/python -m pip install platformio==6.1.18
.venv/bin/pio run -e esp32dev
```

The project pins `espressif32@8.0.0`, which supplies Arduino-ESP32 Core 3.3.12 for this target. CI runs the same build after tests pass. Compilation does not validate electrical behavior. No physical ESP32 bench test has been performed.

## Use real hardware from the browser dashboard

The public browser dashboard supports direct USB serial through the browser's Web Serial API. Use a supported Chromium-based desktop browser over HTTPS, choose **USB serial (Web Serial)**, click **Connect**, and select the ESP32 port. The connection is started only after that user action, and serial data remains in the browser.

The browser cannot open arbitrary UDP sockets, so browser Wi-Fi uses the optional localhost bridge while retaining the existing authenticated UDP protocol. Install the requirements, then open a terminal in the project folder and run:

```bash
WIRECHECK_WIFI_TOKEN=<same-token-as-firmware> .venv/bin/python tools/wirecheck_web_bridge.py
```

In the browser dashboard choose **Wi-Fi via local bridge**, enter the ESP32 IP address, and click **Connect**. The bridge listens only on `127.0.0.1`, checks the configured browser Origin, creates a per-WebSocket session token, keeps the Wi-Fi token out of the browser, adds HMAC-SHA256 authentication and a monotonic nonce to each command, and forwards telemetry only from the selected ESP32. Stop it with `Ctrl+C` when finished. The browser Wi-Fi path does not weaken or bypass the firmware authentication.

If Web Serial is unavailable, use the local Streamlit dashboard with USB serial or the existing authenticated Wi-Fi transport. The browser and bridge must still be used only with disconnected, unpowered, current-limited low-voltage wiring.

### Browser hardware setup, step by step

#### USB serial with Web Serial

1. Use a Chromium-based desktop browser such as Google Chrome or Microsoft Edge. Web Serial is not available in Safari, Firefox, iOS browsers, or most mobile browsers.
2. Open the deployed HTTPS dashboard at <https://mohamedafnnan.github.io/WireCheck/>. Do not open it as a local `file://` URL.
3. In Arduino IDE, install Espressif's classic ESP32 board package, open `firmware/wirecheck_i2c/wirecheck_i2c.ino`, select **ESP32 Dev Module**, select the correct USB port, and upload the firmware. Close Arduino Serial Monitor and any other program using the port.
4. Connect the ESP32 with a data-capable USB cable. A charge-only cable will not appear in the browser port picker.
5. In the WireCheck sidebar, choose **USB serial (Web Serial)** and click **Connect**. Select the ESP32 USB/serial device in the browser picker. The dashboard opens it at 115200 baud, matching the firmware.
6. Configure the same SDA, SCL, and components that are connected to the board. The dashboard sends the configuration after connecting. Use **Live wiring**, **Test**, and **Pre-deployment test** as appropriate.
7. Watch the connection note and telemetry-driven status cards. Use the buzzer test only for a configured buzzer. Confirm LED and relay behavior manually; no relay or LED test command is sent. If the board is unplugged, reconnect it and click **Connect** again. Close the tab or unplug the board to release the port.

The Web Serial connection is direct browser-to-USB. Serial data is not sent to GitHub Pages or stored by the site. The browser still cannot identify every physical VCC, GND, jumper, or sensor fault, so status is diagnostic evidence rather than proof of a specific wire.

#### Wi-Fi through the local bridge

1. Configure the ESP32 Wi-Fi credentials and `WIRECHECK_AUTH_TOKEN` in the ignored local `wirecheck_secrets.h`. The token must match the bridge but is never entered into the webpage.
2. From the repository root, install dependencies in a virtual environment:

   ```bash
   python3 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```

3. Start the local bridge and keep this terminal open:

   ```bash
   WIRECHECK_WIFI_TOKEN='<same-token-as-firmware>' \
     .venv/bin/python tools/wirecheck_web_bridge.py
   ```

   It listens only on `127.0.0.1:8765`; it is not a public server. Never paste the real token into a webpage, README, issue, screenshot, shell history, or commit.
4. Put the computer and ESP32 on the same Wi-Fi network and note the ESP32's local IP. Allow authenticated UDP traffic on port 4210 in the local firewall if prompted.
5. In the browser choose **Wi-Fi via local bridge**, enter the ESP32 IP address, and click **Connect**. The bridge adds the existing HMAC-SHA256 signature and monotonic nonce before forwarding commands to the selected ESP32.
6. Configure the board and components and use the dashboard normally. Stop the bridge with `Ctrl+C` when finished.

Troubleshooting: if Web Serial is missing, use desktop Chrome/Edge over HTTPS and ensure no other serial monitor owns the port. If the picker is empty, try a data cable, another USB port, and the correct ESP32 USB driver. If Wi-Fi says the bridge is unavailable, start the bridge first and verify that `websockets` is installed. If it connects but receives no telemetry, verify the IP, same-network status, UDP 4210 firewall rule, firmware token, and board power. Fix authentication failures by correcting local configuration; never disable authentication.

## Logic-analyzer evidence

WireCheck can analyze a vendor-neutral decoded I²C capture. In the Streamlit sidebar, open **Logic analyzer capture** and upload CSV or JSON. A decoded transaction row contains `timestamp`, `address`, `direction`, and `ack`; `frequency_hz` is optional. A sampled CSV contains `timestamp`, `sda`, and `scl`. The browser dashboard provides the same offline import in **Pre-deployment test**. Quoted CSV fields are supported. Empty, malformed, invalid, and over-2-MiB captures are rejected. Captures are processed locally and are not saved to browser storage, the project, or the event database.

Connect analyzer GND to the low-voltage common ground, CH0 to SDA, and CH1 to SCL. These are parallel, high-impedance observation points. Select a 3.3 V logic threshold. Keep power off while attaching probes. The analyzer must not power the circuit. Saleae and sigrok/PulseView are examples of capture tools; WireCheck does not control a generic analyzer directly.

The report includes ACK/NACK counts, expected/missing/unexpected addresses, decoded frequency when available, sampled transitions and idle levels, stuck-low indicators, and estimated START/STOP-like events and clock rate. Sample-derived waveform values are estimates. These are protocol observations at the probe point. They do not measure VCC, ground resistance, supply behavior under load, or the integrity of an individual jumper.

The parser and evidence rules are implemented in `logic_analyzer.py`; the capture result is intentionally labeled as bus evidence.

## What each component can tell you

| Type | How it is checked | Limit |
|---|---|---|
| I²C | Bus evidence, swapped lines, address, and device reply | LOW/release results are bus evidence, not proof of a specific wire fault |
| DHT11/22 | A valid 40-bit frame and checksum | The software cannot identify one exact DHT wire from a bad reading |
| Signal sensor | Whether anything drives the input | A bare LM35 or high-resistance divider can look disconnected |
| Button | You press it | This confirms the signal path, not every power connection |
| Buzzer | Firmware can send a brief buzzer test; you confirm what happened | A buzzer response does not verify its supply or every wire |
| LED or relay | You confirm the result manually | The firmware does not switch these outputs |
| VCC rail | A 100 kΩ/33 kΩ divider feeds a median ADC voltage estimate | Resistor/ADC/noise/wiring errors apply; no loaded-supply or ripple test |
| Ground path | A second ADC pin uses a weak pull-up for presence evidence | Not a resistance or protective-earth test |

All I²C devices share one SDA/SCL pair. WireCheck reports the likely cause and the evidence it observed. It cannot prove an arbitrary VCC, GND, or individual jumper fault.

## Tests

```bash
.venv/bin/python -m unittest discover tests -v
.venv/bin/python -m py_compile app.py station.py rules.py logic_analyzer.py audio_detection.py buzzer_audio.py wirecheck_import.py tests/test_all.py tests/test_browser_bridge.py tools/wirecheck_web_bridge.py
node --check site/app.js
node --test tests/browser_dashboard.test.cjs
python3 skills/wirecheck-diagram-import/scripts/validate_wirecheck.py wirecheck.project.example.json
git diff --check
.venv/bin/pio run -e esp32dev
```

The full command list, verification record, and hardware-test status are in docs/verification.md.

## Microphone buzzer identification

Each Live wiring buzzer card retains **Test**, **It worked**, and **Nothing happened**, and adds **Identify buzzer type with microphone**. Microphone permission is requested only after that explicit click. The ESP32 probe provides a room-noise baseline, steady HIGH drive, and 660 Hz, 1250 Hz, and 2400 Hz tone intervals, then restores the buzzer GPIO to `INPUT`.

The browser performs Web Audio analysis locally and sends only timestamped RMS, peak-frequency, and commanded-tone features. Raw microphone samples are never uploaded, saved, written to SQLite, placed in history, or committed. The diagnostic reports exactly **likely active**, **likely passive**, or **inconclusive**, with sound detection and confidence. It is additional evidence; the manual confirmation controls remain authoritative.

## Safe GPIO-pair screening

The **Pre-deployment test** tab always provides GPIO-pair screening, even with no configured components. It excludes SDA, SCL, and every GPIO assigned to a non-I²C component, and requires two distinct supported free pins. Both pins must be unused and disconnected from external loads.

This is a weak-pull screening test, not a resistance measurement, Kelvin continuity test, or general-purpose method for locating arbitrary shorts elsewhere in a circuit. The ESP32 uses weak pull-up and pull-down input modes in both directions, never drives opposing output levels, and restores both pins to `INPUT`. Results are likely connected/shorted, no short detected, or inconclusive with an agreement percentage. Older telemetry without `gpio_pair` remains accepted; malformed telemetry is rejected.

## Pinout exports and the 3D board

The sidebar's **Export pinout** panel downloads the current supported GPIO map and configured roles as Markdown (`wirecheck_pinout.md`), JSON (`wirecheck_pinout.json`), or CSV (`wirecheck_pinout.csv`). These are generated on demand and are not saved to the repository.

To use the 3D view, open the browser dashboard and select **3D wiring**. The ESP32-DevKitC V4 model loads from the dashboard itself; it does not need a separate download or account. The page serves the Three.js r128 runtime and matching GLTFLoader locally, with no CDN dependency for the 3D renderer or model.

- Drag on the 3D scene to orbit the board. Use Shift+drag or right-drag to pan, and the mouse wheel or a pinch gesture to zoom. **+**, **−**, and **Reset view** change the camera.
- Add components in the sidebar. The scene builds representative component meshes and curved logical wire paths. Simulator changes and accepted hardware telemetry update the matching cards, meshes, and wire colors.
- Read the status on each component card. Green means OK, red means fault, amber means check, and grey means the board has not supplied enough information.

The board is Innerscene's ESP32-DevKitC V4 CAD model, released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See the [model source and dimensions](https://www.innerscene.com/tools/library/3d-parts/esp32-devkitc-v4-layout-1ab70892). The dashboard serves the GLB from `site/assets/esp32-devkitc-v4.glb` and the pinned Three.js r128 runtime, GLTFLoader, and license notices from `site/vendor/`.

This is a representative board model based on published dimensions. The colored paths and component cards are logical overlays driven by simulator state or telemetry. They do not show actual physical wire routing, prove a wire's location, or measure a real breadboard. Keep the existing disconnected, unpowered, current-limited low-voltage safety rules when testing hardware.

### Sensor and display catalog

The browser dashboard includes a searchable catalog of common modules, including HC-SR04 ultrasonic, 0.96-inch SSD1306 OLED, 16×2 LCD, BME280, MPU6050, DHT11, DHT22, PIR, photoresistor, capacitive soil moisture, servo, relay, rotary encoder, NeoPixel, and microphone modules. Catalog entries prefill a compatible WireCheck component type and a suggested address or GPIO. Selecting a catalog entry displays its complete relevant connection map—power, ground, signal or I²C bus, and module-specific optional pins. For example, HC-SR04 lists **VCC, GND, TRIG, and ECHO**, with a warning that the 5 V Echo signal must be level-shifted before it reaches a 3.3 V ESP32 input. Multi-pin modules are intentionally labeled when the current firmware protocol models only one monitored signal pin.

The local 3D meshes are lightweight visual representations. Their dimensional references are the CC0 Innerscene models for the [HC-SR04 ultrasonic module](https://www.innerscene.com/tools/library/3d-parts/hc-sr04-ultrasonic-module-6c2aeced), [0.96-inch OLED breakout](https://www.innerscene.com/tools/library/3d-parts/0-96-inch-oled-breakout-e4780aab), [DHT22](https://www.innerscene.com/tools/library/3d-parts/dht22-temperature-humidity-sensor-abafcbea), [DHT11 module](https://www.innerscene.com/tools/library/3d-parts/dht11-temperature-and-humidity-sensor-module-f1d233c0), and [16×2 LCD](https://www.innerscene.com/tools/library/3d-parts/16-x-2-character-lcd-75d8c18b). These sources provide STEP downloads and viewer exports such as GLB; the public dashboard keeps the current runtime self-contained and does not fetch CAD files at runtime.

## Repository and deployment

The canonical repository is [https://github.com/mohamedafnnan/WireCheck.git](https://github.com/mohamedafnnan/WireCheck.git). The public browser dashboard is [https://mohamedafnnan.github.io/WireCheck/](https://mohamedafnnan.github.io/WireCheck/). GitHub Actions runs Python and browser tests, compiles the ESP32 Dev Module firmware, packages the site with the tracked firmware copy, uploads the Pages artifact, and deploys only after the preceding jobs pass. See docs/verification.md for reproducible commands, deployment checks, and physical-validation status.

## AI-generated project import

After generating ESP32 or electronics code, an AI can produce a `wirecheck.project.json` artifact using the bundled `wirecheck-diagram-import` skill. In the sidebar, open **Import AI-generated wiring** and upload the JSON file, or a Markdown/text file containing one fenced JSON artifact. WireCheck validates the board pins, component types, GPIO conflicts, names, and I²C addresses before replacing the current project.

A valid import feeds the existing Live wiring cards, 2D wiring overview, 3D wiring view, pre-deployment GPIO-pair exclusions, pinout exports, and reports. The artifact is a logical wiring map; it does not contain source code, credentials, raw microphone data, resistance measurements, or claims that I²C proves VCC/GND continuity.

### Skill and artifact files

The repository includes the skill source in `skills/wirecheck-diagram-import/`:

- `SKILL.md` — instructions for an AI that generates the artifact after it generates code.
- `references/schema.json` — the strict `wirecheck.project` version 1 schema.
- `scripts/validate_wirecheck.py` — dependency-free artifact validator.
- `templates/wirecheck.project.json` — minimal working example.

Convenience copies are available as `wirecheck-diagram-import.skill`, `wirecheck-diagram-import.md`, `wirecheck-diagram-import.txt`, and `wirecheck-diagram-import.json`. `wirecheck.project.example.json` is ready to upload directly. The `.skill` archive is the format to upload as an AI skill; the Markdown, text, and JSON files are equivalent reference/ prompt forms.

The canonical artifact has this shape:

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

The AI should generate the code first, then emit exactly one artifact with the supported kinds `i2c`, `dht`, `sensor`, `button`, `buzzer`, or `led_or_relay`. Use `address` for I²C devices and `gpio` for other components. WireCheck rejects unsupported pins, duplicate names or addresses, GPIO conflicts, malformed JSON, and unsupported schema versions rather than guessing.

Validate an artifact before uploading it:

```bash
python3 skills/wirecheck-diagram-import/scripts/validate_wirecheck.py wirecheck.project.example.json
```

The full project checks are:

```bash
.venv/bin/python -m unittest discover tests -v
.venv/bin/python -m py_compile app.py station.py rules.py logic_analyzer.py audio_detection.py buzzer_audio.py wirecheck_import.py tests/test_all.py tests/test_browser_bridge.py tools/wirecheck_web_bridge.py
node --check site/app.js
node --test tests/browser_dashboard.test.cjs
.venv/bin/python skills/wirecheck-diagram-import/scripts/validate_wirecheck.py wirecheck.project.example.json
.venv/bin/pio run -e esp32dev
```

### Installation

#### Install and run WireCheck

From the project directory, create or activate the ignored virtual environment and install the dependencies:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/streamlit run app.py
```

Open the local Streamlit URL. The **Import AI-generated wiring** panel is in the sidebar. Upload `wirecheck.project.example.json` first if you want to verify the import flow, or upload an artifact generated for your own project. The import replaces the current dashboard project only after schema and pin validation succeeds.

#### Install the AI skill

1. Download `wirecheck-diagram-import.skill`.
2. In the AI coding assistant, open its skills/plugins/custom-skills area and choose **Upload skill**, **Add skill**, or the equivalent import action.
3. Select the `.skill` archive. Do not rename files inside the archive or upload the `.json` project artifact as the skill.
4. In a coding chat, ask the AI to generate the code first and then invoke **WireCheck Diagram Import** to produce `wirecheck.project.json`.
5. Download the generated artifact and upload it into WireCheck under **Import AI-generated wiring**.

If the AI platform does not accept `.skill` archives, upload `wirecheck-diagram-import.md` or paste the contents of `wirecheck-diagram-import.txt` as a reusable instruction. `wirecheck-diagram-import.json` is a machine-readable manifest; it is not the project artifact to upload into the dashboard.

The skill does not install firmware or grant hardware access. Upload the ESP32 firmware separately through Arduino IDE after installing the Espressif ESP32 board package, and keep Wi-Fi secrets local.

## Copy the firmware from the dashboard

1. Start WireCheck using the beginner steps below.
2. Click the **Firmware code** tab at the top.
3. Read the code if you want to learn how the ESP32 works.
4. Click the copy button in the top-right corner of the code box to copy all the code.
5. Paste it into Arduino IDE, or click **Download firmware (.ino)** to save it first.

The dashboard shows the tracked file `firmware/wirecheck_i2c/wirecheck_i2c.ino`. It does not show `wirecheck_secrets.h`, Wi-Fi passwords, authentication tokens, local databases, or other private files.

## Easiest setup for beginners

You do not need an ESP32 to try WireCheck. You can run it in **Simulator** mode on your computer.

### What you need

- A computer.
- Internet access for the first setup.
- Python 3.11 or newer.
- The WireCheck project folder.

Ask an adult or a teacher to help install Python if you are not allowed to install programs.

### Step 1: Download WireCheck

1. Open the [WireCheck GitHub page](https://github.com/mohamedafnnan/WireCheck).
2. Click the green **Code** button.
3. Click **Download ZIP**.
4. Open the downloaded ZIP file.
5. Click **Extract all**.
6. Open the new `WireCheck-main` folder.
7. Open the `wirecheck_i2c` folder inside it.

This is the **project folder**. Keep this folder open.

### Step 2: Install Python

1. Open [python.org/downloads](https://www.python.org/downloads/).
2. Download Python 3.11 or newer.
3. Run the installer.
4. On Windows, tick **Add Python to PATH** before clicking **Install**.

### Step 3: Open a terminal in the project folder

A terminal is a window where you type commands. Do not type these commands into the web browser.

- **Windows:** right-click an empty place inside the `wirecheck_i2c` folder, then choose **Open in Terminal**.
- **macOS:** open Terminal, type `cd ` with a space, drag the `wirecheck_i2c` folder into the Terminal window, then press **Enter**.
- **Linux:** right-click the `wirecheck_i2c` folder and choose **Open in Terminal**.

The terminal should now be inside the `wirecheck_i2c` folder.

### Step 4: Make a private Python workspace

Copy and run **one** command. If you use Windows, run the Windows command.

**Windows:**

```powershell
py -3 -m venv .venv
```

**macOS or Linux:**

```bash
python3 -m venv .venv
```

### Step 5: Install the needed parts

**Windows:**

```powershell
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**macOS or Linux:**

```bash
.venv/bin/python -m pip install -r requirements.txt
```

Wait until the command finishes.

### Step 6: Start WireCheck

**Windows:**

```powershell
.venv\Scripts\python.exe -m streamlit run app.py
```

**macOS or Linux:**

```bash
.venv/bin/python -m streamlit run app.py
```

The terminal will show a web address. It usually looks like this:

```text
http://localhost:8501
```

Hold `Ctrl` and click that address. You can also copy it and paste it into your web browser.

### Step 7: Try the simulator

1. In WireCheck, choose **Simulator**.
2. Add a component in the left sidebar.
3. Open **Live wiring**.
4. Try the **Simulate faults** controls.

You can use the simulator without an ESP32. Simulator results are for learning and UI testing. They do not test a real wire.

### Step 8: Stop the program

When you are finished, go back to the terminal window and press **Ctrl+C** once. The browser page can then be closed.

### Optional: import a project made by an AI

1. Upload `wirecheck-diagram-import.skill` to your AI coding tool.
2. Ask the AI to write the code first.
3. Ask it to create a `wirecheck.project.json` file.
4. In WireCheck, open **Import AI-generated wiring** in the left sidebar.
5. Choose the JSON file.
6. Click **Import into dashboard**.

The AI file describes a logical wiring plan. It does not give the AI access to your computer or ESP32.

### Optional: run the tests

Open a second terminal in the project folder. Keep the first terminal running WireCheck. Then run:

**Windows:**

```powershell
.venv\Scripts\python.exe -m unittest discover tests -v
```

**macOS or Linux:**

```bash
.venv/bin/python -m unittest discover tests -v
```

You should see `OK` at the end.

## Multi-channel continuity tester review

The repository includes `docs/multichannel-continuity-review.md`, which evaluates the supplied 50–100+ wire-harness tester concept against the current project. The useful guidance is to keep the electrical test wired, disconnected, unpowered, protected, and current-limited; use a stored expected wiring map; compare the complete observed connection pattern; and develop in stages from one channel to small modular fixtures before attempting larger harnesses.

WireCheck's current GPIO-pair feature is only a weak-pull screening test. It is not a full harness continuity tester, resistance measurement, insulation test, or certified safety instrument. Do not connect it to mains, energized equipment, unknown circuits, or a harness that remains connected to another power source. Wireless telemetry cannot prove an electrical path.

A future 50–100+ channel implementation must first define two-end fixtures, drive/sense switching that prevents sneak paths, current limits and input protection, measurement thresholds, an endpoint-map protocol, and bench tests for known-good, open, shorted, and miswired harnesses. The report's recommendations are recorded as a roadmap rather than being presented as implemented functionality.

## Board profiles and board-aware 3D wiring

The dashboard now requires an explicit board profile in the configuration sidebar. It supports:

- **ESP32 DevKit 30-pin (WROOM)** — classic ESP32 defaults to SDA GPIO21 and SCL GPIO22.
- **ESP32 DevKit 38-pin (WROOM)** — classic ESP32 header expansion with input-only GPIO34–39 exposed as appropriate.
- **ESP32-S3-DevKitC-1** — defaults to SDA GPIO8 and SCL GPIO9; USB GPIO19/20, UART GPIO43/44, GPIO48, and Octal flash/PSRAM caveats are called out.
- **ESP32 Mini · compact S3 reference** — follows the Arduino Nano ESP32 mapping as a named reference only. “ESP32 Mini” is not a universal electrical or mechanical standard, so the exact silkscreen must be checked before wiring.

The selected profile controls supported GPIO validation, ADC sense options, default I²C pins, persisted project state, pinout exports, firmware selection, and the logical 3D wire endpoints. The 3D scene displays GPIO labels and physical header references from the selected profile. The classic profiles can use the bundled local DevKitC V4 GLB; S3 and compact-S3 profiles intentionally use clearly labeled procedural board meshes because a generic model would imply an inaccurate physical layout. The overlay remains logical evidence, not a measured wire location.

Firmware sources and PlatformIO environments are available at `firmware/wirecheck_esp32_30`, `firmware/wirecheck_esp32_38`, `firmware/wirecheck_esp32_s3`, and `firmware/wirecheck_esp32_mini_s3`. The compact S3 firmware is explicitly tied to the Arduino Nano ESP32 reference and must not be treated as a universal third-party Mini sketch. Source links and pin-table notes are collected in [`docs/board-reference-sources.md`](docs/board-reference-sources.md).
