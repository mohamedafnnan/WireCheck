"""Parse AI-generated WireCheck project interchange documents.

The interchange format is intentionally JSON-first. Markdown and text files may
contain one fenced JSON object, allowing an AI to explain its design around the
machine-readable artifact without making the dashboard parse prose.
"""
import json
import re

from rules import PINS, TYPES, validate_project

FORMAT = "wirecheck.project"
VERSION = 1
_KIND_TO_TYPE = {
    "i": "I", "i2c": "I", "i2c_device": "I",
    "d": "D", "dht": "D", "dht11": "D", "dht22": "D",
    "s": "S", "sensor": "S", "signal_sensor": "S",
    "b": "B", "button": "B", "switch": "B",
    "z": "Z", "buzzer": "Z",
    "o": "O", "led": "O", "relay": "O", "led_or_relay": "O",
}


def _int(value, field):
    if isinstance(value, bool):
        raise ValueError(f"{field} must be an integer")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        try:
            return int(value.strip(), 0)
        except ValueError:
            pass
    raise ValueError(f"{field} must be an integer or 0x-prefixed number")


def _document_object(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("WireCheck import is empty")
    candidates = [text.strip()]
    candidates.extend(match.group(1).strip() for match in re.finditer(r"```(?:json|wirecheck)?\s*\n?(.*?)```", text, re.I | re.S))
    error = None
    for candidate in candidates:
        try:
            value = json.loads(candidate)
            if isinstance(value, dict):
                return value
            error = ValueError("top-level value is not an object")
        except json.JSONDecodeError as exc:
            error = exc
    raise ValueError(f"WireCheck import must contain one JSON object: {error}")


def document_to_project(document):
    if not isinstance(document, dict):
        raise ValueError("WireCheck document must be a JSON object")
    if document.get("format") not in (None, FORMAT):
        raise ValueError(f"unsupported WireCheck format: {document.get('format')}")
    if document.get("version", VERSION) != VERSION:
        raise ValueError("unsupported WireCheck document version")
    board = document.get("board") if isinstance(document.get("board"), dict) else document
    sda = _int(board.get("sda", 21), "board.sda")
    scl = _int(board.get("scl", 22), "board.scl")
    raw_parts = document.get("components", document.get("parts"))
    if not isinstance(raw_parts, list):
        raise ValueError("WireCheck document needs a components array")
    parts = []
    for index, item in enumerate(raw_parts, 1):
        if not isinstance(item, dict):
            raise ValueError(f"components[{index}] must be an object")
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError(f"components[{index}].name must be non-empty")
        raw_kind = item.get("kind", item.get("type"))
        kind = _KIND_TO_TYPE.get(str(raw_kind).strip().lower()) if raw_kind is not None else None
        if kind is None or kind not in TYPES:
            raise ValueError(f"components[{index}].kind is unsupported")
        value = item.get("address") if kind == "I" else item.get("gpio", item.get("pin", item.get("arg")))
        if value is None:
            raise ValueError(f"components[{index}] needs an address" if kind == "I" else f"components[{index}] needs gpio")
        parts.append({"name": name.strip(), "type": kind, "arg": _int(value, f"components[{index}] value")})
    project = {"sda": sda, "scl": scl, "parts": parts}
    if "vcc_sense" in board:
        project["vcc_sense"] = _int(board["vcc_sense"], "board.vcc_sense") if board["vcc_sense"] is not None else None
    if "gnd_sense" in board:
        project["gnd_sense"] = _int(board["gnd_sense"], "board.gnd_sense") if board["gnd_sense"] is not None else None
    errors = validate_project(project)
    if errors:
        raise ValueError("; ".join(errors))
    return project


def parse_wirecheck_text(text):
    """Parse JSON, Markdown-fenced JSON, or plain text containing fenced JSON."""
    return document_to_project(_document_object(text))


def parse_wirecheck_bytes(data):
    return parse_wirecheck_text(data.decode("utf-8-sig"))


def project_to_document(project):
    """Return the canonical AI/import representation for an existing project."""
    errors = validate_project(project)
    if errors:
        raise ValueError("; ".join(errors))
    reverse = {"I": "i2c", "D": "dht", "S": "sensor", "B": "button", "Z": "buzzer", "O": "led_or_relay"}
    components = []
    for part in project["parts"]:
        item = {"name": part["name"], "kind": reverse[part["type"]]}
        item["address" if part["type"] == "I" else "gpio"] = hex(part["arg"]) if part["type"] == "I" else part["arg"]
        components.append(item)
    board = {"sda": project["sda"], "scl": project["scl"]}
    if project.get("vcc_sense") is not None:
        board["vcc_sense"] = project["vcc_sense"]
    if project.get("gnd_sense") is not None:
        board["gnd_sense"] = project["gnd_sense"]
    return {"format": FORMAT, "version": VERSION, "board": board, "components": components}
