"""Vendor-neutral logic-analyzer capture parsing for WireCheck.

The preferred interchange format is decoded JSON or CSV with one transaction per
row: timestamp, address, direction, ack, and optional frequency_hz. A sampled
CSV with timestamp, sda, and scl is also accepted for basic line/timing evidence.
This module deliberately reports evidence, not a claim about a particular wire.
"""
import csv
import io
import json
from collections import Counter


DIRECTIONS = {"r", "read", "w", "write"}


def _number(value, name):
    try:
        return float(value)
    except (TypeError, ValueError):
        raise ValueError(f"capture {name} must be numeric") from None


def _bit(value, name):
    if isinstance(value, bool):
        return int(value)
    if str(value).strip().lower() in {"1", "high", "true", "on"}:
        return 1
    if str(value).strip().lower() in {"0", "low", "false", "off"}:
        return 0
    raise ValueError(f"capture {name} must be 0 or 1")


def parse_capture_bytes(data):
    """Return normalized capture rows from JSON or CSV bytes."""
    try:
        text = data.decode("utf-8-sig") if isinstance(data, bytes) else str(data)
    except UnicodeDecodeError:
        raise ValueError("logic-analyzer capture must be UTF-8 JSON or CSV") from None
    try:
        document = json.loads(text)
    except json.JSONDecodeError:
        reader = csv.DictReader(io.StringIO(text))
        rows = list(reader)
        if not rows or not reader.fieldnames:
            raise ValueError("capture is neither valid JSON nor a non-empty CSV")
        document = rows
    if isinstance(document, dict):
        rows = document.get("transactions", document.get("samples", document.get("data")))
        if rows is None:
            raise ValueError("JSON capture needs transactions, samples, or data")
    else:
        rows = document
    if not isinstance(rows, list) or not rows:
        raise ValueError("capture rows must be a non-empty list")
    normalized = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ValueError(f"capture row {index + 1} must be an object")
        item = dict(row)
        timestamp = item.get("timestamp", item.get("time", item.get("t", index)))
        item["timestamp"] = _number(timestamp, "timestamp")
        if "address" in item and item["address"] not in (None, ""):
            raw = item["address"]
            try:
                item["address"] = int(str(raw), 0)
            except ValueError:
                raise ValueError(f"capture row {index + 1} address is invalid") from None
            if not 1 <= item["address"] <= 126:
                raise ValueError(f"capture row {index + 1} address is outside 0x01..0x7E")
            item["direction"] = str(item.get("direction", "write")).lower()
            if item["direction"] not in DIRECTIONS:
                raise ValueError(f"capture row {index + 1} direction is invalid")
            item["ack"] = str(item.get("ack", item.get("acked", "true"))).lower() in {"1", "true", "yes", "ack"}
        for key in ("sda", "scl"):
            if key in item and item[key] not in (None, ""):
                item[key] = _bit(item[key], key)
        if "frequency_hz" in item and item["frequency_hz"] not in (None, ""):
            item["frequency_hz"] = _number(item["frequency_hz"], "frequency_hz")
        normalized.append(item)
    normalized.sort(key=lambda row: row["timestamp"])
    return normalized


def analyze_capture(rows, expected_addresses=()):
    """Summarize decoded transactions and sampled line evidence."""
    if not rows:
        raise ValueError("capture has no rows")
    decoded = [row for row in rows if "address" in row]
    samples = [row for row in rows if "sda" in row and "scl" in row]
    addresses = Counter(row["address"] for row in decoded)
    acked = sum(row.get("ack", False) for row in decoded)
    nacked = len(decoded) - acked
    frequencies = [row["frequency_hz"] for row in decoded if row.get("frequency_hz")]
    if len(samples) > 1:
        intervals = [b["timestamp"] - a["timestamp"] for a, b in zip(samples, samples[1:]) if b["timestamp"] > a["timestamp"]]
        transitions = sum(a["sda"] != b["sda"] or a["scl"] != b["scl"] for a, b in zip(samples, samples[1:]))
        idle_high = samples[0]["sda"] == 1 and samples[0]["scl"] == 1
        line_evidence = {"idle_high": idle_high, "transitions": transitions,
                         "sda_stuck_low": all(row["sda"] == 0 for row in samples),
                         "scl_stuck_low": all(row["scl"] == 0 for row in samples),
                         "sample_count": len(samples)}
        if not frequencies and intervals:
            line_evidence["sample_interval"] = sum(intervals) / len(intervals)
    else:
        line_evidence = {"idle_high": None, "transitions": None,
                         "sda_stuck_low": None, "scl_stuck_low": None,
                         "sample_count": len(samples)}
    expected = set(expected_addresses)
    observed = set(addresses)
    missing = sorted(expected - observed)
    unexpected = sorted(observed - expected) if expected else []
    if decoded and nacked == 0:
        state = "ok" if not missing else "check"
    elif decoded:
        state = "fault" if nacked == len(decoded) else "check"
    elif line_evidence["sda_stuck_low"] or line_evidence["scl_stuck_low"]:
        state = "fault"
    else:
        state = "unknown"
    return {"state": state, "transactions": len(decoded),
            "addresses": sorted(addresses), "address_counts": dict(addresses),
            "acked": acked, "nacked": nacked, "missing_addresses": missing,
            "unexpected_addresses": unexpected,
            "frequency_hz": (sum(frequencies) / len(frequencies) if frequencies else None),
            "line": line_evidence,
            "explanation": _explanation(state, missing, nacked, line_evidence)}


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
        return "Decoded transactions and ACKs provide strong bus evidence; they do not prove a particular physical jumper."
    return "The capture does not contain enough decoded evidence for a confident conclusion."
