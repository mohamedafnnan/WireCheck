"""Defensive vendor-neutral I²C logic-analyzer capture parsing and analysis.

Canonical decoded transaction rows have timestamp, address (7-bit), direction,
and ack; frequency_hz is optional. Sampled rows have timestamp, sda, and scl.
The module reports observed evidence and never claims continuity or rail quality.
"""
import csv
import io
import json
import math
import re
from collections import Counter

MAX_CAPTURE_BYTES = 2 * 1024 * 1024
MAX_CAPTURE_ROWS = 100_000
MAX_FIELD_CHARS = 4096
MAX_FREQUENCY_HZ = 100_000_000
_DECIMAL = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$")
_ALLOWED_FIELDS = {"timestamp", "time", "t", "address", "direction", "ack", "acked", "frequency_hz", "sda", "scl", "note"}
DIRECTIONS = {"r": "read", "read": "read", "w": "write", "write": "write"}
_TRUE = {"1", "true", "yes", "ack", "acked"}
_FALSE = {"0", "false", "no", "nack", "nacked"}


def _number(value, name, *, positive=False):
    if isinstance(value, bool) or value is None or (isinstance(value, str) and not value.strip()):
        raise ValueError(f"capture {name} must be numeric")
    if isinstance(value, str) and not _DECIMAL.fullmatch(value.strip()):
        raise ValueError(f"capture {name} must be a finite decimal number")
    if not isinstance(value, (int, float, str)):
        raise ValueError(f"capture {name} must be numeric")
    try:
        result = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"capture {name} must be numeric") from None
    if not math.isfinite(result) or result < 0 or (positive and result <= 0):
        raise ValueError(f"capture {name} must be a finite {'positive ' if positive else 'non-negative '}number")
    return result


def _address(value, row_number):
    if isinstance(value, bool) or value is None:
        raise ValueError(f"capture row {row_number} address is invalid")
    try:
        raw = str(value).strip()
        address = int(raw, 16) if raw.lower().startswith("0x") else int(raw, 10)
    except (TypeError, ValueError):
        raise ValueError(f"capture row {row_number} address is invalid") from None
    if not 1 <= address <= 126:
        raise ValueError(f"capture row {row_number} address is outside 0x01..0x7E")
    return address


def _bit(value, name):
    if isinstance(value, bool):
        return int(value)
    raw = str(value).strip().lower()
    if raw in {"1", "high", "true", "on"}:
        return 1
    if raw in {"0", "low", "false", "off"}:
        return 0
    raise ValueError(f"capture {name} must be 0 or 1")


def _ack(value, row_number):
    if isinstance(value, bool):
        return value
    raw = str(value).strip().lower()
    if raw in _TRUE:
        return True
    if raw in _FALSE:
        return False
    raise ValueError(f"capture row {row_number} ACK must be true/false or ACK/NACK")


def _csv_rows(text):
    try:
        reader = csv.reader(io.StringIO(text, newline=""), strict=True)
        names = [str(name or "").strip().lower() for name in next(reader, [])]
        if (not names or any(not name or len(name) > MAX_FIELD_CHARS for name in names)
                or len(names) != len(set(names))):
            raise ValueError("capture CSV needs unique, non-empty, bounded column names")
        rows = []
        for row_number, values in enumerate(reader, 2):
            if not values:
                raise ValueError(f"capture CSV row {row_number} is empty")
            if len(values) != len(names) or any(len(value) > MAX_FIELD_CHARS for value in values):
                raise ValueError("capture CSV row is malformed or has an oversized field")
            rows.append(dict(zip(names, values)))
            if len(rows) > MAX_CAPTURE_ROWS:
                raise ValueError(f"capture exceeds {MAX_CAPTURE_ROWS} rows")
        if not rows:
            raise ValueError("capture CSV has no data rows")
        return rows
    except csv.Error as exc:
        raise ValueError(f"capture CSV is malformed: {exc}") from None


def parse_capture_bytes(data):
    """Return normalized transaction and/or sampled rows from bounded UTF-8 JSON/CSV."""
    if isinstance(data, bytes):
        if len(data) > MAX_CAPTURE_BYTES:
            raise ValueError(f"capture exceeds {MAX_CAPTURE_BYTES} bytes")
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise ValueError("logic-analyzer capture must be UTF-8 JSON or CSV") from None
    else:
        text = str(data)
        if len(text.encode("utf-8")) > MAX_CAPTURE_BYTES:
            raise ValueError(f"capture exceeds {MAX_CAPTURE_BYTES} bytes")
    if not text.strip():
        raise ValueError("capture is empty")
    try:
        document = json.loads(text)
    except json.JSONDecodeError:
        rows = _csv_rows(text)
    else:
        if isinstance(document, dict):
            rows = document.get("transactions", document.get("samples", document.get("data")))
            if rows is None:
                raise ValueError("JSON capture needs transactions, samples, or data")
        else:
            rows = document
    if not isinstance(rows, list) or not rows:
        raise ValueError("capture rows must be a non-empty list")
    if len(rows) > MAX_CAPTURE_ROWS:
        raise ValueError(f"capture exceeds {MAX_CAPTURE_ROWS} rows")
    normalized = []
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict) or not row:
            raise ValueError(f"capture row {index} must be a non-empty object")
        if any(len(str(value)) > MAX_FIELD_CHARS for value in row.values()):
            raise ValueError(f"capture row {index} contains an oversized field")
        item = {}
        for key, value in row.items():
            normalized_key = str(key).strip().lower()
            if not normalized_key or normalized_key in item:
                raise ValueError(f"capture row {index} has duplicate or empty field names")
            if normalized_key not in _ALLOWED_FIELDS:
                raise ValueError(f"capture row {index} has unsupported field {normalized_key!r}")
            item[normalized_key] = value
        if "timestamp" not in item and "time" not in item and "t" not in item:
            raise ValueError(f"capture row {index} needs a timestamp")
        item["timestamp"] = _number(item.get("timestamp", item.get("time", item.get("t"))), "timestamp")
        if normalized and item["timestamp"] < normalized[-1]["timestamp"]:
            raise ValueError(f"capture row {index} timestamp goes backwards")
        is_transaction = "address" in item and item["address"] not in (None, "")
        has_sda = item.get("sda") not in (None, "")
        has_scl = item.get("scl") not in (None, "")
        if is_transaction:
            item["address"] = _address(item["address"], index)
            if "direction" not in item or str(item["direction"]).strip().lower() not in DIRECTIONS:
                raise ValueError(f"capture row {index} direction must be read or write")
            item["direction"] = DIRECTIONS[str(item["direction"]).strip().lower()]
            ack_value = item.get("ack", item.get("acked"))
            if ack_value is None or (isinstance(ack_value, str) and not ack_value.strip()):
                raise ValueError(f"capture row {index} needs an ACK/NACK value")
            item["ack"] = _ack(ack_value, index)
            item.pop("acked", None)
        if has_sda != has_scl:
            raise ValueError(f"capture row {index} must include both SDA and SCL")
        if has_sda:
            item["sda"] = _bit(item["sda"], "SDA")
            item["scl"] = _bit(item["scl"], "SCL")
        if not is_transaction and not has_sda:
            raise ValueError(f"capture row {index} must contain a decoded transaction or SDA/SCL samples")
        if "frequency_hz" in item and item["frequency_hz"] not in (None, ""):
            frequency = _number(item["frequency_hz"], "frequency_hz", positive=True)
            if frequency > MAX_FREQUENCY_HZ:
                raise ValueError(f"capture frequency_hz exceeds {MAX_FREQUENCY_HZ}")
            item["frequency_hz"] = frequency
        normalized.append(item)
    return normalized


def analyze_capture(rows, expected_addresses=()):
    """Summarize decoded transaction counts and sampled I²C line evidence."""
    if not isinstance(rows, list) or not rows:
        raise ValueError("capture has no rows")
    decoded = [row for row in rows if "address" in row]
    samples = [row for row in rows if "sda" in row and "scl" in row]
    addresses = Counter(row["address"] for row in decoded)
    acked = sum(bool(row["ack"]) for row in decoded)
    nacked = len(decoded) - acked
    frequencies = [row["frequency_hz"] for row in decoded if row.get("frequency_hz")]
    line = {"idle_high": None, "transitions": None, "sda_transitions": None,
            "scl_transitions": None, "sda_stuck_low": None, "scl_stuck_low": None,
            "sda_static_high": None, "scl_static_high": None,
            "start_like_estimate": None, "stop_like_estimate": None,
            "estimated_clock_hz": None, "sample_count": len(samples)}
    if samples:
        line["sda_stuck_low"] = all(row["sda"] == 0 for row in samples)
        line["scl_stuck_low"] = all(row["scl"] == 0 for row in samples)
        line["sda_static_high"] = all(row["sda"] == 1 for row in samples)
        line["scl_static_high"] = all(row["scl"] == 1 for row in samples)
        line["idle_high"] = samples[0]["sda"] == 1 and samples[0]["scl"] == 1
    if len(samples) > 1:
        edges = list(zip(samples, samples[1:]))
        sda_changes = sum(a["sda"] != b["sda"] for a, b in edges)
        scl_changes = sum(a["scl"] != b["scl"] for a, b in edges)
        line.update(transitions=sum(a["sda"] != b["sda"] or a["scl"] != b["scl"] for a, b in edges),
                    sda_transitions=sda_changes, scl_transitions=scl_changes)
        start_like = sum(a["sda"] == 1 and b["sda"] == 0 and a["scl"] == 1 and b["scl"] == 1 for a, b in edges)
        stop_like = sum(a["sda"] == 0 and b["sda"] == 1 and a["scl"] == 1 and b["scl"] == 1 for a, b in edges)
        line["start_like_estimate"] = start_like
        line["stop_like_estimate"] = stop_like
        duration = samples[-1]["timestamp"] - samples[0]["timestamp"]
        if duration > 0 and scl_changes >= 2:
            line["estimated_clock_hz"] = scl_changes / (2 * duration)
        line["capture_duration_s"] = duration
    expected = set(expected_addresses)
    if any(not isinstance(addr, int) or isinstance(addr, bool) or not 1 <= addr <= 126 for addr in expected):
        raise ValueError("expected addresses must be 7-bit I²C addresses")
    observed = set(addresses)
    missing = sorted(expected - observed)
    unexpected = sorted(observed - expected) if expected else []
    if decoded and nacked == 0:
        state = "ok" if not missing else "check"
    elif decoded:
        state = "fault" if nacked == len(decoded) else "check"
    elif line["sda_stuck_low"] or line["scl_stuck_low"]:
        state = "fault"
    else:
        state = "unknown"
    return {"state": state, "transactions": len(decoded), "addresses": sorted(addresses),
            "address_counts": dict(addresses), "acked": acked, "nacked": nacked,
            "missing_addresses": missing, "unexpected_addresses": unexpected,
            "frequency_hz": (sum(frequencies) / len(frequencies) if frequencies else None),
            "line": line, "explanation": _explanation(state, missing, nacked, line)}


def _explanation(state, missing, nacked, line):
    if line.get("sda_stuck_low"):
        return "SDA stayed LOW throughout the sampled capture. Check a stuck device, short, or pull-up."
    if line.get("scl_stuck_low"):
        return "SCL stayed LOW throughout the sampled capture. Check a stuck device, short, or clock stretching."
    if missing:
        return "The analyzer observed traffic, but the expected address did not appear."
    if nacked:
        return f"The analyzer observed {nacked} NACK response(s); check address, power, ground, and module wiring."
    if state == "ok":
        return "Decoded transactions and ACKs provide strong bus-interface evidence at the probe point; they do not prove VCC, GND, or a particular physical jumper."
    return "The capture does not contain enough decoded evidence for a confident conclusion."
