# WireCheck: see which connection is not working

## Run
    pip install -r requirements.txt
    streamlit run app.py
Add components in the sidebar. They are saved in `components.json`. Start with "Simulator".

## Firmware
1. Arduino IDE with "esp32 by Espressif". Board: ESP32 Dev Module (classic ESP32).
2. Open `firmware/wirecheck_i2c/wirecheck_i2c.ino`.
3. USB works without Wi-Fi credentials. Upload once for serial mode.
4. For Wi-Fi, copy `firmware/wirecheck_i2c/wirecheck_secrets.h.example` to `wirecheck_secrets.h` and set the hotspot name, password, and a long random `WIRECHECK_AUTH_TOKEN` there.
5. Do not commit `wirecheck_secrets.h`; it is ignored by Git.
6. Set the same token in the laptop environment: `WIRECHECK_WIFI_TOKEN=<same-token>`.
7. Upload, then pick the COM port (close Serial Monitor) or "Wi-Fi (over the air)" in the sidebar.
For Wi-Fi, allow Python through the firewall (UDP 4210). Commands are HMAC-SHA256 authenticated and include a monotonic nonce.

## What each type can tell you
| Type | How it is checked | Limit |
|---|---|---|
| I2C | Automatic: bus evidence, swapped lines, address, no reply | Lines are open-drain; pull-ups are required. LOW/release results are evidence, not proof of one loose wire |
| DHT11/22 | Automatic: valid 40-bit frame and checksum | Cannot say which wire; readings are not used for diagnosis |
| Sensor with signal output | Automatic: is anything driving the pin | A bare LM35 or high-resistance divider can falsely look disconnected. Analog values on GPIO32/33 only |
| Button | You press it | Only confirms the signal path |
| Buzzer, LED, relay | Board switches it on, you confirm | Not monitored afterwards |

All I2C devices share one SDA/SCL pair. Up to 8 components. WireCheck reports a likely cause and the evidence it observed; it cannot prove an arbitrary VCC, GND, or individual jumper fault.

## Safety
- Use 3.3 V signals only. A 5 V output into an ESP32 pin can damage it.
- Never drive a motor, bare relay coil or other heavy load directly from a pin; use a driver module.
- Set the correct type: "Test" drives the pin as an output.

## Before demoing
Pull each wire of each real component and write down what the dashboard says.
Demo only what behaves correctly every time.

## Tests
    python -m unittest discover tests
