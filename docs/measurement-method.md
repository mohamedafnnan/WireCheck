# WireCheck rail evidence and continuity limits

WireCheck can add two optional measurements to the ESP32 telemetry. They are intentionally described as evidence rather than proof of arbitrary wire continuity.

## VCC sense

Connect the remote 3.3 V rail to an ADC sense input through a 100 kOhm / 33 kOhm resistor divider. The divider is approximately 4.03:1, so a 3.3 V rail produces about 0.82 V at the ESP32 ADC. Use only the documented low-voltage rail and verify the divider with a meter before connecting it. Configure GPIO32 or GPIO33 as the VCC ADC pin. The firmware uses calibrated `analogReadMilliVolts` conversion and reports the reconstructed rail voltage in millivolts.

The VCC result is classified as `ok` from 2.8 V through 3.6 V, `low` below 2.8 V, and `high` above 3.6 V. These thresholds are diagnostic defaults, not power-supply certification. The ADC reference varies between chips, so calibration, resistor tolerance, wiring, and noise affect accuracy.

## Ground presence sense

Configure the second ADC input as the ground sense pin and connect it using the project's current-limited, weak-pull arrangement. The input is sampled with a weak pull-up. A connected remote ground path should pull the reading near 0 mV and is classified as `ok`; an open path rises toward the pull-up and is classified as `open`; an intermediate result is `check`.

This is a low-current ground-presence test. It does not measure resistance, protective-earth safety, contact resistance, or milliohm continuity. Never replace a safety ground test or a certified instrument with this feature.

## True low-resistance continuity

A real resistance measurement requires a known current and a voltage measurement. For low resistance, use separate current and voltage-sense leads in a four-wire Kelvin arrangement. A future WireCheck hardware revision could add a controlled current source and Kelvin inputs; the current ESP32 GPIO design does not claim to do this.

## Sources

Espressif, [ADC documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/index.html), documents the nominal 1100 mV reference, chip-to-chip variation, attenuation, and the need for calibration. Espressif's [ADC calibration documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc/adc_calibration.html) describes line-fitting calibration, raw-to-voltage conversion, multisampling, and noise reduction. Woodhouse, McLagan, and Palmer, [“Effective use of continuity testing to assess grounding system integrity”](https://ieeexplore.ieee.org/abstract/document/7165541/), discusses deliberate continuity testing for grounding integrity. AEMC's [four-wire Kelvin application note](https://www.aemc.com/userfiles/files/resources/micro-ohmmeter/APP-4WireKelvin.pdf) explains why separate current and voltage leads matter for low-resistance measurements.
