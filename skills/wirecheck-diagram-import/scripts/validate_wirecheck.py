#!/usr/bin/env python3
"""Validate a canonical WireCheck project v1 JSON artifact."""
import json
import sys
from pathlib import Path

SUPPORTED = {4, 5, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33}
SENSE_PINS = {32, 33}
KINDS = {"i2c", "dht", "sensor", "button", "buzzer", "led_or_relay"}
TOP_FIELDS = {"format", "version", "board", "components"}
BOARD_FIELDS = {"sda", "scl", "vcc_sense", "gnd_sense"}


def integer(value):
    return isinstance(value, int) and not isinstance(value, bool)


def parse_address(value):
    if integer(value):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if raw.lower().startswith("0x"):
            digits = raw[2:]
            if not digits or any(c not in "0123456789abcdefABCDEF" for c in digits):
                raise ValueError("address must be a complete 0x-prefixed hexadecimal number")
            return int(digits, 16)
        if raw.isdecimal():
            return int(raw, 10)
    raise ValueError("address must be an integer or complete decimal/0x-prefixed number")


def validate(document):
    if not isinstance(document, dict) or set(document) != TOP_FIELDS:
        raise ValueError("document must contain exactly format, version, board, and components")
    if document["format"] != "wirecheck.project" or not integer(document["version"]) or document["version"] != 1:
        raise ValueError("format must be wirecheck.project version 1")
    board = document["board"]
    if not isinstance(board, dict) or not {"sda", "scl"}.issubset(board) or set(board) - BOARD_FIELDS:
        raise ValueError("board has missing or unsupported fields")
    sda, scl = board["sda"], board["scl"]
    if not integer(sda) or not integer(scl) or sda not in SUPPORTED or scl not in SUPPORTED or sda == scl:
        raise ValueError("board SDA/SCL must be distinct supported GPIOs")
    used = {sda, scl}
    for key in ("vcc_sense", "gnd_sense"):
        value = board.get(key)
        if value is None:
            continue
        if not integer(value) or value not in SENSE_PINS or value in used:
            raise ValueError(f"{key} must be an unused GPIO32 or GPIO33")
        used.add(value)
    components = document["components"]
    if not isinstance(components, list) or len(components) > 8:
        raise ValueError("components must be an array of at most 8 items")
    names, addresses = set(), set()
    for item in components:
        if not isinstance(item, dict):
            raise ValueError("component must be an object")
        name, kind = item.get("name"), item.get("kind")
        if not isinstance(name, str) or not name.strip() or name.strip().casefold() in names:
            raise ValueError("component names must be non-empty and unique")
        names.add(name.strip().casefold())
        if kind not in KINDS:
            raise ValueError(f"unsupported component kind: {kind}")
        expected = {"name", "kind", "address"} if kind == "i2c" else {"name", "kind", "gpio"}
        if set(item) != expected:
            raise ValueError("component fields do not match its kind")
        if kind == "i2c":
            address = parse_address(item["address"])
            if not 1 <= address <= 126 or address in addresses:
                raise ValueError("I2C addresses must be unique and in 1..126")
            addresses.add(address)
        else:
            gpio = item["gpio"]
            if not integer(gpio) or gpio not in SUPPORTED or gpio in used:
                raise ValueError("component GPIOs must be supported and unique")
            used.add(gpio)
    return True


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: validate_wirecheck.py wirecheck.project.json")
    document = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    validate(document)
    print("valid wirecheck.project v1")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit(f"invalid: {exc}")
