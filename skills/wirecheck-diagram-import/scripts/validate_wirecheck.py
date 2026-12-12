#!/usr/bin/env python3
"""Validate a WireCheck JSON artifact without third-party dependencies."""
import json
import sys
from pathlib import Path

SUPPORTED = {4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33}
KINDS = {"i2c", "dht", "sensor", "button", "buzzer", "led_or_relay"}

def integer(value):
    return isinstance(value, int) and not isinstance(value, bool)

def parse_address(value):
    if integer(value): return value
    if isinstance(value, str): return int(value, 0)
    raise ValueError("address must be an integer or 0x-prefixed string")

def validate(document):
    if document.get("format") != "wirecheck.project" or document.get("version") != 1:
        raise ValueError("format must be wirecheck.project version 1")
    board = document.get("board", {})
    sda, scl = board.get("sda"), board.get("scl")
    if sda not in SUPPORTED or scl not in SUPPORTED or sda == scl:
        raise ValueError("board SDA/SCL must be distinct supported GPIOs")
    components = document.get("components")
    if not isinstance(components, list) or len(components) > 8:
        raise ValueError("components must be an array of at most 8 items")
    names, addresses, gpios = set(), set(), {sda, scl}
    for item in components:
        name, kind = item.get("name"), item.get("kind")
        if not isinstance(name, str) or not name.strip() or name in names:
            raise ValueError("component names must be non-empty and unique")
        names.add(name)
        if kind not in KINDS:
            raise ValueError(f"unsupported component kind: {kind}")
        if kind == "i2c":
            address = parse_address(item.get("address"))
            if not 1 <= address <= 126 or address in addresses:
                raise ValueError("I2C addresses must be unique and in 1..126")
            addresses.add(address)
        else:
            gpio = item.get("gpio")
            if gpio not in SUPPORTED or gpio in gpios:
                raise ValueError("component GPIOs must be supported, unique, and separate from SDA/SCL")
            gpios.add(gpio)
    return True

def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: validate_wirecheck.py wirecheck.project.json")
    document = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    validate(document)
    print("valid wirecheck.project v1")

if __name__ == "__main__":
    try: main()
    except (OSError, ValueError, json.JSONDecodeError) as exc: raise SystemExit(f"invalid: {exc}")
