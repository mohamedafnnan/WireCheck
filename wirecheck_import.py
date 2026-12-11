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
MAX_IMPORT_BYTES = 2 * 1024 * 1024
_KIND_TO_TYPE = {
    "i2c": "I", "dht": "D", "sensor": "S",
    "button": "B", "buzzer": "Z", "led_or_relay": "O",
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


def _integer(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _address(value, field):
    if isinstance(value, bool):
        raise ValueError(f"{field} must be a 7-bit I2C address")
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        raw = value.strip()
        if raw.lower().startswith("0x") and re.fullmatch(r"0[xX][0-9a-fA-F]+", raw):
            return int(raw[2:], 16)
        if raw.isdecimal():
            return int(raw, 10)
    raise ValueError(f"{field} must be a complete decimal or hexadecimal address")


def _document_object(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("WireCheck import is empty")
    candidates = [text.strip()]
    if "```" in text:
        matches = list(re.finditer(r"```([A-Za-z0-9_-]*)[ \t]*\r?\n(.*?)```", text, re.S))
        if len(matches) != 1 or matches[0].group(1).lower() not in ("", "json", "wirecheck"):
            raise ValueError("WireCheck import must contain exactly one supported fenced JSON object")
        candidates = [matches[0].group(2).strip()]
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
    if set(document) != {"format", "version", "board", "components"}:
        raise ValueError("WireCheck v1 requires exactly format, version, board, and components")
    if document.get("format") != FORMAT:
        raise ValueError(f"unsupported WireCheck format: {document.get('format')}")
    version = document.get("version", VERSION)
    if isinstance(version, bool) or not isinstance(version, int) or version != VERSION:
        raise ValueError("unsupported WireCheck document version")
    board = document.get("board")
    if (not isinstance(board, dict) or not {"sda", "scl"}.issubset(board)
            or set(board) - {"sda", "scl", "vcc_sense", "gnd_sense"}):
        raise ValueError("WireCheck board has missing or unsupported fields")
    if not _integer(board["sda"]) or not _integer(board["scl"]):
        raise ValueError("board.sda and board.scl must be integers")
    sda, scl = board["sda"], board["scl"]
    raw_parts = document.get("components")
    if not isinstance(raw_parts, list):
        raise ValueError("WireCheck document needs a components array")
    parts = []
    for index, item in enumerate(raw_parts, 1):
        if not isinstance(item, dict):
            raise ValueError(f"components[{index}] must be an object")
        name = item.get("name")
        if not isinstance(name, str) or not name.strip():
            raise ValueError(f"components[{index}].name must be non-empty")
        raw_kind = item.get("kind")
        kind = _KIND_TO_TYPE.get(str(raw_kind).strip().lower()) if raw_kind is not None else None
        if kind is None or kind not in TYPES:
            raise ValueError(f"components[{index}].kind is unsupported")
        expected = {"name", "kind", "address"} if kind == "I" else {"name", "kind", "gpio"}
        if set(item) != expected:
            raise ValueError(f"components[{index}] fields do not match its kind")
        value = item["address"] if kind == "I" else item["gpio"]
        if kind != "I" and not _integer(value):
            raise ValueError(f"components[{index}].gpio must be an integer")
        arg = _address(value, f"components[{index}].address") if kind == "I" else value
        parts.append({"name": name.strip(), "type": kind, "arg": arg})
    project = {"sda": sda, "scl": scl, "parts": parts}
    if "vcc_sense" in board:
        value = board["vcc_sense"]
        if value is not None and not _integer(value):
            raise ValueError("board.vcc_sense must be an integer or null")
        project["vcc_sense"] = value
    if "gnd_sense" in board:
        value = board["gnd_sense"]
        if value is not None and not _integer(value):
            raise ValueError("board.gnd_sense must be an integer or null")
        project["gnd_sense"] = value
    errors = validate_project(project)
    if errors:
        raise ValueError("; ".join(errors))
    return project


def parse_wirecheck_text(text):
    """Parse JSON, Markdown-fenced JSON, or plain text containing fenced JSON."""
    return document_to_project(_document_object(text))


def parse_wirecheck_bytes(data):
    if not isinstance(data, (bytes, bytearray)):
        raise ValueError("WireCheck import must be bytes")
    if len(data) > MAX_IMPORT_BYTES:
        raise ValueError(f"WireCheck import exceeds {MAX_IMPORT_BYTES} bytes")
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
