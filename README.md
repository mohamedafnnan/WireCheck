# WireCheck: see which connection is not working

## Run
    pip install -r requirements.txt
    streamlit run app.py
Add components in the sidebar. They are saved in `components.json`. Start with "Simulator".

## Firmware (upload once, no edits per project)
1. Arduino IDE with "esp32 by Espressif". Board: ESP32 Dev Module (classic ESP32).
2. Open `firmware/wirecheck_i2c/wirecheck_i2c.ino`.
3. For wireless, set `WIFI_NAME` and `WIFI_PASSWORD` (2.4 GHz hotspot). Do not push the password to GitHub.
4. Upload.
Then pick the COM port (close Serial Monitor) or "Wi-Fi (over the air)" in the sidebar.
For Wi-Fi, allow Python through the firewall (UDP 4210).

## What each type can tell you
| Type | How it is checked | Limit |
|---|---|---|
| I2C | Automatic: SDA, SCL, swapped, address, no reply | VCC and GND are inferred; needs module pull-ups |
| DHT11/22 | Automatic: does it answer | Cannot say which wire; not the readings |
| Sensor with signal output | Automatic: is anything driving the pin | A bare LM35 or high-resistance divider can falsely look disconnected. Analog values on GPIO32/33 only |
| Button | You press it | Only confirms the signal path |
| Buzzer, LED, relay | Board switches it on, you confirm | Not monitored afterwards |

All I2C devices share one SDA/SCL pair. Up to 8 components.

## Safety
- Use 3.3 V signals only. A 5 V output into an ESP32 pin can damage it.
- Never drive a motor, bare relay coil or other heavy load directly from a pin; use a driver module.
- Set the correct type: "Test" drives the pin as an output.

## Before demoing
Pull each wire of each real component and write down what the dashboard says.
Demo only what behaves correctly every time.

## Tests
    python -m unittest discover tests
