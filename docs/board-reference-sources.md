# Board reference sources

Verified 2026-12-12 for board-aware WireCheck UI and 3D overlays.

## Classic ESP32 DevKitC V4

Official Espressif guide: https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html

Relevant facts used by the dashboard:

- J2 exposes 3V3, EN, GPIO36/VP, GPIO39/VN, GPIO34, GPIO35, GPIO32, GPIO33, GPIO25, GPIO26, GPIO27, GPIO14, GPIO12, GND, GPIO13, GPIO9, GPIO10, GPIO11/CMD, 5V.
- J3 exposes GND, GPIO23, GPIO22, GPIO1/TX, GPIO3/RX, GPIO21, GND, GPIO19, GPIO18, GPIO5, GPIO17, GPIO16, GPIO4, GPIO0, GPIO2, GPIO15, GPIO8/D1, GPIO7/D0, GPIO6/CLK.
- GPIO6-11 are used internally for SPI flash and should be avoided.
- GPIO16 and GPIO17 are available on WROOM/SOLO boards but may be reserved on WROVER variants.
- Power options are mutually exclusive: USB, 5V/GND, or 3V3/GND.

## ESP32-S3-DevKitC-1 v1.0

Official Espressif guide: https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.0.html

Relevant facts used by the dashboard:

- Header GPIOs include GPIO0-21 and GPIO26-48, with board-specific power, reset, TX/RX, and ground pins.
- GPIO35, GPIO36, and GPIO37 can be reserved for internal flash/PSRAM communication on Octal SPI variants; they are not safe universal defaults.
- GPIO48 drives the onboard RGB LED.
- USB pins use GPIO19/GPIO20; UART header pins use GPIO43/GPIO44.
- Power options are USB, 5V/GND, or 3V3/GND.

## Compact ESP32 reference

Arduino Nano ESP32 official pin map: https://docs.arduino.cc/tutorials/nano-esp32/cheat-sheet/

This is an ESP32-S3-based compact board, not a generic "ESP32 Mini" electrical standard. Its documented mapping includes D0=GPIO44, D1=GPIO43, D2=GPIO5, D3=GPIO6, D4=GPIO7, D5=GPIO8, D6=GPIO9, D7=GPIO10, D8=GPIO17, D9=GPIO18, D10=GPIO21, D11=GPIO38, D12=GPIO47, D13=GPIO48, A0=GPIO1, A1=GPIO2, A2=GPIO3, A3=GPIO4, A4=GPIO11, A5=GPIO12, A6=GPIO13, A7=GPIO14.

Because "ESP32 Mini" is used by several unrelated third-party boards, the UI labels this profile as a compact ESP32/S3 reference and warns users to verify the exact board silkscreen before wiring.

## CAD/model references

- HC-SR04 CC0 STEP: https://www.innerscene.com/tools/library/3d-parts/hc-sr04-ultrasonic-module-6c2aeced
- 0.96-inch OLED CC0 STEP: https://www.innerscene.com/tools/library/3d-parts/0-96-inch-oled-breakout-e4780aab
- ESP32-S3 official pin layout and dimensions are linked from the Espressif guide above.

The browser 3D renderer uses local procedural board meshes and explicit GPIO labels. It does not claim a generic third-party ESP32 Mini board has one universal physical layout.
