"""Component types, the command sent to the board, and the diagnosis for each component."""
import zlib

TYPES = {  # code: (label, can the board check it without you?)
    "I": ("I2C device (OLED, BMP280, MPU6050)", True),
    "D": ("DHT11 / DHT22", True),
    "S": ("Sensor module with a signal output (PIR, soil, gas)", True),
    "B": ("Button or switch (to GND)", False),
    "Z": ("Buzzer", False),
    "O": ("LED or relay module", False),
}
PINS = [4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]
MAX_PARTS = 8
SILENT_AFTER = 5.0


def problems(parts, sda, scl):
    """Setup mistakes that must be fixed before anything is sent to the board."""
    out = []
    if len(parts) > MAX_PARTS:
        out.append(f"At most {MAX_PARTS} components")
    names = [p["name"] for p in parts]
    if len(set(names)) != len(names):
        out.append("Every component needs a different name")
    i2c = [p["arg"] for p in parts if p["type"] == "I"]
    if len(set(i2c)) != len(i2c):
        out.append("Two I2C devices cannot share one address")
    if any(not 0 < a < 127 for a in i2c):
        out.append("I2C addresses run from 0x01 to 0x7E")
    used = [p["arg"] for p in parts if p["type"] != "I"] + ([sda, scl] if i2c else [])
    clash = sorted({p for p in used if used.count(p) > 1})
    if clash or sda == scl:
        out.append(f"Pin used twice: {', '.join(f'GPIO{p}' for p in clash) or f'GPIO{sda}'}")
    return out


def command(parts, sda, scl):
    body = ";".join(f"{p['type']}:{p['arg']}" for p in parts)
    cfg_id = zlib.crc32(f"{sda} {scl} {body}".encode()) & 0x7FFFFFFF
    return cfg_id, f"C {cfg_id} {sda} {scl} {body}\n"


def _d(state, code, title, fix="", **wires):
    return dict(state=state, code=code, title=title, fix=fix, wires=wires)


def _i2c(part, sample, parts, sda, scl):
    sda_up, scl_up, addr = sample["sda"], sample["scl"], part["arg"]
    if not sda_up and not scl_up:
        return _d("fault", "NO_POWER", "I2C bus looks unpowered or unconnected",
                  "Check VCC and GND first, then both data wires.",
                  VCC="fault", GND="check", SDA="check", SCL="check")
    if not sda_up:
        return _d("fault", "SDA_FAULT", "SDA line is not connected",
                  f"Reseat SDA on GPIO{sda}, and check it is not shorted to GND.",
                  VCC="ok", GND="unknown", SDA="fault", SCL="ok")
    if not scl_up:
        return _d("fault", "SCL_FAULT", "SCL line is not connected",
                  f"Reseat SCL on GPIO{scl}, and check it is not shorted to GND.",
                  VCC="ok", GND="unknown", SDA="ok", SCL="fault")
    if addr in sample["found"]:
        return _d("ok", "OK", "Responding", VCC="ok", GND="ok", SDA="ok", SCL="ok")
    if addr in sample["reversed"]:
        return _d("fault", "SWAPPED", "SDA and SCL are swapped", "Swap this device's SDA and SCL.",
                  VCC="ok", GND="ok", SDA="fault", SCL="fault")
    expected = {p["arg"] for p in parts if p["type"] == "I"}
    strays = [hex(a) for a in sample["found"] if a not in expected]
    if strays:
        return _d("fault", "WRONG_ADDRESS", f"Not at {hex(addr)}; something replies at "
                  f"{', '.join(strays)}", "Correct the address of this component.",
                  VCC="check", GND="check", SDA="check", SCL="check")
    if expected & set(sample["found"]):
        return _d("fault", "DEVICE_SILENT", "Other I2C devices reply, this one does not",
                  "The bus works, so check this device's own four wires, then the module.",
                  VCC="check", GND="check", SDA="check", SCL="check")
    return _d("fault", "NO_REPLY", "Lines are pulled up but nothing replies",
              "Check GND, then try another module.",
              VCC="unknown", GND="check", SDA="unknown", SCL="unknown")


def diagnose(parts, sample, age, sda=21, scl=22):
    """One result per component, in the same order as `parts`."""
    if sample is None or age > SILENT_AFTER:
        return [_d("unknown", "BOARD_SILENT", "No data from the board",
                   "Check board power and the sketch. USB: close Serial Monitor. "
                   "Wi-Fi: same hotspot and firewall.") for _ in parts]
    out = []
    for part, value in zip(parts, sample["r"]):
        kind, pin = part["type"], part["arg"]
        if kind == "I":
            d = _i2c(part, sample, parts, sda, scl)
        elif kind == "D":
            if value >= 40:
                d = _d("ok", "OK", "Responding", SIGNAL="ok")
            else:
                d = _d("fault", "DHT_SILENT", "Sensor does not answer",
                       f"Check VCC, GND and DATA on GPIO{pin}.", SIGNAL="fault")
        elif kind == "S":
            if value < 0:
                d = _d("fault", "SIGNAL_FLOATING", "Nothing is driving the signal pin",
                       f"Check the signal wire on GPIO{pin}, then the module's power.",
                       SIGNAL="fault")
            else:
                d = _d("ok", "OK", f"Signal present (reads {value})", SIGNAL="ok")
        elif kind == "B":
            d = _d("check", "PRESSED" if value else "RELEASED",
                   "Pressed (or shorted to GND)" if value else "Released",
                   "Hold the button for 2 seconds, then let go.", SIGNAL="unknown")
        else:
            d = _d("check", "NEEDS_YOU", "Cannot report back",
                   "Press Test, then say whether it worked.", SIGNAL="unknown")
        out.append(d)
    return out
