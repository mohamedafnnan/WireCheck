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
