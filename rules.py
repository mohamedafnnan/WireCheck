"""WireCheck configuration, protocol helpers, validation, and diagnosis rules."""
import hashlib
import hmac
import zlib

TYPES = {
    "I": ("I2C device (OLED, BMP280, MPU6050)", True),
    "D": ("DHT11 / DHT22", True),
    "S": ("Sensor module with a signal output (PIR, soil, gas)", True),
    "B": ("Button or switch (to GND)", False),
    "Z": ("Buzzer", False),
    "O": ("LED or relay module", False),
}
PINS = [4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]
ADC_SENSE_PINS = [32, 33]
MAX_PARTS = 8
SILENT_AFTER = 5.0
DHT_OK = 1
DHT_TIMEOUT = -1
DHT_BAD_CHECKSUM = -2
GPIO_PAIR_RESULTS = {"short", "separate", "inconclusive", "none"}


def _integer(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_project(project):
    """Return actionable errors for a project loaded from disk or the UI."""
    errors = []
    if not isinstance(project, dict):
        return ["Project must be a JSON object"]
    if set(project) - {"sda", "scl", "vcc_sense", "gnd_sense", "parts"}:
        errors.append("Project contains unsupported fields")
    sda, scl, parts = project.get("sda"), project.get("scl"), project.get("parts")
    vcc_sense, gnd_sense = project.get("vcc_sense"), project.get("gnd_sense")
    if not _integer(sda) or sda not in PINS:
        errors.append("SDA must be a supported GPIO number")
    if not _integer(scl) or scl not in PINS:
        errors.append("SCL must be a supported GPIO number")
    if _integer(sda) and _integer(scl) and sda == scl:
        errors.append("SDA and SCL must use different GPIO pins")
    for field, value in (("vcc_sense", vcc_sense), ("gnd_sense", gnd_sense)):
        if value is not None and (not _integer(value) or value not in ADC_SENSE_PINS):
            errors.append(f"{field} must be GPIO32, GPIO33, or null")
    if _integer(vcc_sense) and _integer(gnd_sense) and vcc_sense == gnd_sense:
        errors.append("VCC and ground sense pins must be different")
    if not isinstance(parts, list):
        return errors + ["parts must be a list"]
    if len(parts) > MAX_PARTS:
        errors.append(f"At most {MAX_PARTS} components")
    names, i2c_addresses, used_pins = set(), set(), []
    for index, part in enumerate(parts):
        prefix = f"Component {index + 1}"
        if not isinstance(part, dict):
            errors.append(f"{prefix} must be an object")
            continue
        if set(part) - {"name", "type", "arg"}:
            errors.append(f"{prefix} contains unsupported fields")
        name, kind, arg = part.get("name"), part.get("type"), part.get("arg")
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{prefix} needs a non-empty name")
        elif name.strip().casefold() in names:
            errors.append(f"Duplicate component name: {name}")
        else:
            names.add(name.strip().casefold())
        if not isinstance(kind, str) or kind not in TYPES:
            errors.append(f"{prefix} has an unknown component type")
            continue
        if not _integer(arg):
            errors.append(f"{prefix} needs an integer address or GPIO")
            continue
        if kind == "I":
            if not 1 <= arg <= 126:
                errors.append(f"{prefix} I2C address must be from 0x01 to 0x7E")
            elif arg in i2c_addresses:
                errors.append(f"Two I2C devices cannot share address 0x{arg:02X}")
            i2c_addresses.add(arg)
        else:
            if arg not in PINS:
                errors.append(f"{prefix} uses an unsupported GPIO")
            used_pins.append(arg)
    if _integer(sda):
        used_pins.append(sda)
    if _integer(scl):
        used_pins.append(scl)
    if _integer(vcc_sense):
        used_pins.append(vcc_sense)
    if _integer(gnd_sense):
        used_pins.append(gnd_sense)
    clashes = sorted({pin for pin in used_pins if used_pins.count(pin) > 1})
    errors.extend(f"Pin used twice: GPIO{pin}" for pin in clashes if f"Pin used twice: GPIO{pin}" not in errors)
    return errors


def problems(parts, sda, scl, vcc_sense=None, gnd_sense=None):
    project_errors = validate_project({"parts": parts, "sda": sda, "scl": scl,
                                        "vcc_sense": vcc_sense, "gnd_sense": gnd_sense})
    return project_errors


def command(parts, sda, scl, vcc_sense=None, gnd_sense=None):
    options = []
    if vcc_sense is not None:
        options.append(f"V:{vcc_sense}")
    if gnd_sense is not None:
        options.append(f"G:{gnd_sense}")
    body = ";".join(options + [f"{p['type']}:{p['arg']}" for p in parts])
    cfg_id = zlib.crc32(f"{sda} {scl} {body}".encode()) & 0x7FFFFFFF
    return cfg_id, f"C {cfg_id} {sda} {scl} {body}\n"


def signed_command(payload, key, nonce):
    """Build an authenticated command envelope for Wi-Fi transport."""
    payload = payload.rstrip("\r\n")
    message = f"{nonce}\n{payload}".encode()
    signature = hmac.new(key.encode(), message, hashlib.sha256).hexdigest()
    return f"A {nonce} {signature} {payload}\n".encode()


def _d(state, code, title, fix="", **wires):
    return dict(state=state, code=code, title=title, fix=fix, wires=wires)


def _i2c(part, sample, parts, sda, scl):
    line = sample.get("line") or {}
    sda_up = bool(line.get("sda_released_high", sample["sda"]))
    scl_up = bool(line.get("scl_released_high", sample["scl"]))
    sda_drive = line.get("sda_drive_low", True)
    scl_drive = line.get("scl_drive_low", True)
    rail = sample.get("rail") or {}
    vcc_wire = ("ok" if rail.get("vcc_state") == "ok" else
                "unknown" if not rail or rail.get("vcc_state") == "unknown" else "check")
    gnd_wire = ("ok" if rail.get("gnd_state") == "ok" else
                "unknown" if not rail or rail.get("gnd_state") == "unknown" else "check")
    addr = part["arg"]
    if sda_drive is False:
        return _d("fault", "SDA_STUCK_HIGH", "SDA cannot be pulled LOW",
                  f"Check for a short to 3V3 on SDA GPIO{sda}.", VCC=vcc_wire, GND=gnd_wire, SDA="fault", SCL="check")
    if scl_drive is False:
        return _d("fault", "SCL_STUCK_HIGH", "SCL cannot be pulled LOW",
                  f"Check for a short to 3V3 on SCL GPIO{scl}.", VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="fault")
    if not sda_up and not scl_up:
        return _d("check", "BUS_LOW", "I2C bus is LOW; power or pull-ups need checking",
                  "Check VCC, GND and external pull-ups before calling this a wiring fault.",
                  VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="check")
    if not sda_up:
        return _d("check", "SDA_LOW", "SDA is not released HIGH",
                  "Check the SDA pull-up and wiring. This is an electrical clue, not proof of a loose wire.",
                  VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="ok")
    if not scl_up:
        return _d("check", "SCL_LOW", "SCL is not released HIGH",
                  "Check the SCL pull-up and wiring. This is an electrical clue, not proof of a loose wire.",
                  VCC=vcc_wire, GND=gnd_wire, SDA="ok", SCL="check")
    if addr in sample["found"]:
        return _d("ok", "OK", "Responding", VCC=vcc_wire, GND=gnd_wire, SDA="ok", SCL="ok")
    if addr in sample["reversed"]:
        return _d("fault", "SWAPPED", "SDA and SCL are likely swapped", "Swap this device's SDA and SCL.",
                  VCC=vcc_wire, GND=gnd_wire, SDA="fault", SCL="fault")
    expected = {p["arg"] for p in parts if p["type"] == "I"}
    strays = [hex(a) for a in sample["found"] if a not in expected]
    if strays:
        return _d("fault", "WRONG_ADDRESS", f"Not at {hex(addr)}; something replies at {', '.join(strays)}",
                  "Correct the address of this component.", VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="check")
    if expected & set(sample["found"]):
        return _d("fault", "DEVICE_SILENT", "Other I2C devices reply, this one does not",
                  "The bus works, so check this device's own four wires, then the module.",
                  VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="check")
    return _d("check", "NO_REPLY", "No I2C device replied",
              "Check the device address, VCC, GND and both data wires.", VCC=vcc_wire, GND=gnd_wire, SDA="check", SCL="check")


def diagnose(parts, sample, age, sda=21, scl=22):
    """One result per component, with ambiguous electrical cases marked check."""
    if sample is None or age > SILENT_AFTER:
        return [_d("unknown", "BOARD_SILENT", "No data from the board",
                    "Check board power and the sketch. USB: close Serial Monitor. Wi-Fi: same hotspot and firewall.") for _ in parts]
    if len(sample["r"]) != len(parts):
        raise ValueError("board result count does not match project")
    out = []
    for part, value in zip(parts, sample["r"]):
        kind, pin = part["type"], part["arg"]
        if kind == "I":
            d = _i2c(part, sample, parts, sda, scl)
        elif kind == "D":
            if value == DHT_OK:
                d = _d("ok", "OK", "Valid DHT frame received", SIGNAL="ok")
            elif value == DHT_BAD_CHECKSUM:
                d = _d("fault", "DHT_BAD_CHECKSUM", "Sensor replied but checksum failed",
                       f"Check VCC, GND and DATA on GPIO{pin}; keep the sensor wiring short.", SIGNAL="fault")
            else:
                d = _d("fault", "DHT_TIMEOUT", "Sensor did not return a valid frame",
                       f"Check VCC, GND and DATA on GPIO{pin}.", SIGNAL="fault")
        elif kind == "S":
            if value < 0:
                d = _d("check", "SIGNAL_FLOATING", "Signal may be floating",
                       f"Check the signal wire on GPIO{pin}, then the module's power and pull-up.", SIGNAL="check")
            else:
                d = _d("ok", "OK", f"Signal present (reads {value})", SIGNAL="ok")
        elif kind == "B":
            d = _d("check", "PRESSED" if value else "RELEASED",
                   "Pressed (or shorted to GND)" if value else "Released",
                   "Hold the button for 2 seconds, then let go.", SIGNAL="unknown")
        else:
            instruction = ("Test the buzzer manually and confirm what happened." if kind == "Z" else
                           "Check the LED or relay manually and confirm what happened.")
            d = _d("check", "NEEDS_YOU", "Cannot report back", instruction, SIGNAL="unknown")
        out.append(d)
    return out


def validate_sample(sample, parts):
    """Return an error string or None; reject malformed board data before diagnosis."""
    if not isinstance(sample, dict):
        return "board packet is not an object"
    required = {"cfg", "sda", "scl", "found", "reversed", "r"}
    if not required.issubset(sample):
        return "board packet is missing required fields"
    if not all(_integer(sample[k]) for k in ("cfg", "sda", "scl")) or sample["sda"] not in (0, 1) or sample["scl"] not in (0, 1):
        return "board line flags are invalid"
    if not isinstance(sample["r"], list) or len(sample["r"]) != len(parts) or not all(_integer(v) for v in sample["r"]):
        return "board result list is invalid"
    for key in ("found", "reversed"):
        values = sample[key]
        if not isinstance(values, list) or not all(_integer(v) and 1 <= v <= 126 for v in values):
            return f"board {key} list is invalid"
        if len(values) != len(set(values)):
            return f"board {key} list contains duplicates"
    line = sample.get("line")
    if line is not None:
        if not isinstance(line, dict):
            return "board line evidence is invalid"
        keys = ("sda_drive_low", "scl_drive_low", "sda_released_high", "scl_released_high")
        if any(line.get(k) not in (0, 1, False, True) for k in keys):
            return "board line evidence flags are invalid"
    rail = sample.get("rail")
    if rail is not None:
        if not isinstance(rail, dict):
            return "board rail evidence is invalid"
        if not _integer(rail.get("vcc_mv")) or not _integer(rail.get("gnd_mv")):
            return "board rail voltage fields are invalid"
        if rail.get("vcc_mv") < -1 or rail.get("gnd_mv") < -1:
            return "board rail voltage cannot be negative"
        if rail.get("vcc_state") not in {"ok", "low", "high", "unstable", "unknown"}:
            return "board VCC state is invalid"
        if rail.get("gnd_state") not in {"ok", "open", "check", "unknown"}:
            return "board ground state is invalid"
        if "vcc_span_mv" in rail and (not _integer(rail["vcc_span_mv"]) or rail["vcc_span_mv"] < -1):
            return "board VCC variation field is invalid"
    pair = sample.get("gpio_pair")
    if pair is not None:
        if not isinstance(pair, dict) or pair.get("result") not in GPIO_PAIR_RESULTS:
            return "board GPIO-pair telemetry is invalid"
        a, b, agreement = pair.get("a"), pair.get("b"), pair.get("agreement")
        if not all(_integer(value) for value in (a, b)) or not isinstance(agreement, (int, float)):
            return "board GPIO-pair telemetry fields are invalid"
        if isinstance(agreement, bool) or not 0 <= agreement <= 100:
            return "board GPIO-pair agreement is invalid"
        if pair["result"] == "none":
            if (a, b, agreement) != (-1, -1, 0):
                return "none GPIO-pair telemetry must be -1, -1, 0"
        elif a not in PINS or b not in PINS or a == b:
            return "GPIO-pair pins must be distinct supported GPIOs"
    return None
