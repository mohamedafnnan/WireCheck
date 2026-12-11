"""Talks to the board (USB, Wi-Fi or simulator), tracks each component and stores history."""
import json
import os
import socket
import sqlite3
import threading
import time
from contextlib import closing
from pathlib import Path

import serial
from serial.tools import list_ports

from rules import PINS, command, diagnose, signed_command, validate_project, validate_sample

SIMULATOR = "Simulator (no hardware)"
WIFI = "Wi-Fi (over the air)"
UDP_PORT = 4210
DB = Path(__file__).with_name("wirecheck.db")
SIM_STATES = {
    "I": ["Connected", "This device disconnected", "SDA/SCL swapped", "SDA line broken",
          "SCL line broken"],
    "D": ["Connected", "Disconnected"],
    "S": ["Connected", "Signal wire pulled"],
    "B": ["Released", "Pressed"],
}


def ports():
    return [SIMULATOR, WIFI] + [p.device for p in list_ports.comports()]


class Station:
    def __init__(self, db=DB, auth_token=None):
        self.db = str(db)
        self.auth_token = os.environ.get("WIRECHECK_WIFI_TOKEN", "") if auth_token is None else auth_token
        self.command_nonce = int(time.time() * 1000)
        self._sql("CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, at REAL,"
                  " component TEXT, code TEXT, title TEXT, fix TEXT)")
        self._sql("CREATE TABLE IF NOT EXISTS tests(id INTEGER PRIMARY KEY, at REAL,"
                  " result TEXT, details TEXT)")
        self.lock = threading.RLock()
        self.port, self.parts, self.sda, self.scl = SIMULATOR, [], 21, 22
        self.vcc_sense, self.gnd_sense = None, None
        self._vcc_history = []
        self.sim, self.error, self.outbox = {}, "", []
        self._reset()
        threading.Thread(target=self._loop, daemon=True).start()

    def _sql(self, sql, args=()):
        with closing(sqlite3.connect(self.db, timeout=5)) as db, db:
            db.row_factory = sqlite3.Row
            return [dict(r) for r in db.execute(sql, args)]

    def rows(self, table):
        assert table in ("events", "tests")
        return self._sql(f"SELECT * FROM {table} ORDER BY id DESC")

    def clear(self):
        with self.lock:
            with closing(sqlite3.connect(self.db, timeout=5)) as db, db:
                db.execute("DELETE FROM events")
                db.execute("DELETE FROM tests")

    def _reset(self):
        self.sample, self.sample_at, self.since = None, 0.0, time.time()
        self._vcc_history = []
        self.status, self.pending, self.history = {}, {}, {}
        self.sim = {}
        self.confirmed, self.buttons, self.test, self.board_ip = {}, {}, None, None
        self.gpio_pair = {"result": "none", "a": -1, "b": -1, "agreement": 0}
        self.gpio_pair_pending = None
        self.outbox = []

    def configure(self, port, parts, sda, scl, vcc_sense=None, gnd_sense=None):
        errors = validate_project(dict(parts=parts, sda=sda, scl=scl,
                                       vcc_sense=vcc_sense, gnd_sense=gnd_sense))
        if errors:
            raise ValueError("Invalid station configuration: " + "; ".join(errors))
        with self.lock:
            if (port, parts, sda, scl, vcc_sense, gnd_sense) != (self.port, self.parts, self.sda, self.scl, self.vcc_sense, self.gnd_sense):
                self.port, self.sda, self.scl, self.error = port, sda, scl, ""
                self.vcc_sense, self.gnd_sense = vcc_sense, gnd_sense
                self.parts = [dict(p) for p in parts]
                self._reset()

    def trigger(self, index):
        """Queue only the controlled buzzer output test; other loads stay manual."""
        with self.lock:
            if index < 0 or index >= len(self.parts) or self.parts[index]["type"] != "Z":
                return False
            self.outbox.append(f"T {index}\n".encode())
            return True

    def identify_buzzer(self, index):
        """Start the controlled firmware probe for a configured buzzer."""
        with self.lock:
            if index < 0 or index >= len(self.parts) or self.parts[index]["type"] != "Z":
                return False
            self.outbox.append(f"M {index}\n".encode())
            return True

    def probe_gpio_pair(self, a, b):
        """Queue a weak-pull screening probe, refusing occupied or unsafe pins."""
        with self.lock:
            occupied = {self.sda, self.scl, self.vcc_sense, self.gnd_sense} | {
                p["arg"] for p in self.parts if p["type"] != "I"}
            if a not in PINS or b not in PINS or a == b or a in occupied or b in occupied:
                return False
            self.gpio_pair_pending = (a, b)
            self.gpio_pair = {"result": "inconclusive", "a": a, "b": b, "agreement": 0}
            self.outbox.append(f"P {a} {b}\n".encode())
            return True

    def confirm(self, name, worked):
        with self.lock:
            self.confirmed[name] = (worked, time.time())
            self._log(name, "CONFIRMED_OK" if worked else "CONFIRMED_FAIL",
                      "You confirmed it works" if worked else "You saw nothing happen",
                      "" if worked else "Check its signal wire, GND and power, then retest.")

    def _log(self, name, code, title, fix):
        self._sql("INSERT INTO events(at,component,code,title,fix) VALUES(?,?,?,?,?)",
                  (time.time(), name, code, title, fix))

    def view(self):
        """Current result per component, including what you confirmed by hand."""
        with self.lock:
            out = []
            for p in self.parts:
                name = p["name"]
                d = dict(self.status.get(name) or dict(
                    state="unknown", code="WAITING", title="Waiting for the board", fix="",
                    wires={}), name=name, type=p["type"], arg=p["arg"])
                if d["code"] != "BOARD_SILENT":
                    if p["type"] in "ZO" and name in self.confirmed:
                        worked, _ = self.confirmed[name]
                        d.update(state="ok" if worked else "fault",
                                 title="Confirmed by you" if worked else "You saw nothing happen",
                                 fix="" if worked else "Check signal wire, GND and power.",
                                 wires={"SIGNAL": "ok" if worked else "fault"})
                    if p["type"] == "B" and self.buttons.get(name) == {"PRESSED", "RELEASED"}:
                        d.update(state="ok", title="Press and release both seen", fix="",
                                 wires={"SIGNAL": "ok"})
                out.append(d)
            return out

    def handle_line(self, line):
        """True: accepted. False: board has an old component list. None: not from our sketch."""
        try:
            s = json.loads(line)
            cfg_id, results = s["cfg"], s["r"]
            s["sda"], s["scl"], s["found"], s["reversed"]
        except (ValueError, KeyError, TypeError):
            return None
        expected_cfg = command(self.parts, self.sda, self.scl, self.vcc_sense, self.gnd_sense)[0]
        if isinstance(cfg_id, int) and cfg_id != expected_cfg:
            return False
        if isinstance(results, list) and len(results) != len(self.parts):
            return False
        if validate_sample(s, self.parts):
            return None
        with self.lock:
            rail = s.get("rail")
            if self.vcc_sense is not None and rail and rail.get("vcc_mv", -1) >= 0:
                self._vcc_history.append(rail["vcc_mv"])
                del self._vcc_history[:-8]
                span = max(self._vcc_history) - min(self._vcc_history)
                rail["vcc_span_mv"] = max(rail.get("vcc_span_mv", 0), span)
                if span > 100 and rail.get("vcc_state") == "ok":
                    rail["vcc_state"] = "unstable"
            self.sample, self.sample_at = s, time.time()
            pair = s.get("gpio_pair")
            if pair is not None and self.gpio_pair_pending == (pair["a"], pair["b"]):
                self.gpio_pair = dict(pair)
                self.gpio_pair_pending = None
            self._evaluate(new_sample=True)
        return True

    def _evaluate(self, new_sample=False):
        now = time.time()
        if self.sample is None and now - self.since < 5:
            return
        results = diagnose(self.parts, self.sample, now - (self.sample_at or self.since),
                           self.sda, self.scl)
        for p, d in zip(self.parts, results):
            name = p["name"]
            # Two matching readings in a row before changing, so one glitch is not an event.
            code, count = self.pending.get(name, (None, 0))
            count = count + 1 if code == d["code"] else 1
            self.pending[name] = (d["code"], count)
            if count < 2 and d["code"] != "BOARD_SILENT":
                continue
            old = self.status.get(name)
            self.status[name] = d
            if p["type"] == "B" and d["code"] != "BOARD_SILENT":
                self.buttons.setdefault(name, set()).add(d["code"])
            if (not old or old["code"] != d["code"]) and d["state"] != "check":
                self._log(name, d["code"], d["title"], d["fix"])
        if new_sample:
            for p, d in zip(self.parts, results):
                if p["type"] in "IDS":
                    log = self.history.setdefault(p["name"], [])
                    log.append((now, d["code"]))
                    del log[:-90]
                    if self.test and not self.test["done"]:
                        self.test["codes"].setdefault(p["name"], []).append(d["code"])

    def unstable(self, name):
        with self.lock:
            recent = [c for at, c in self.history.get(name, []) if time.time() - at <= 20]
        return sum(a != b for a, b in zip(recent, recent[1:])) >= 4

    def start_test(self, seconds=10):
        with self.lock:
            self.test = dict(end=time.time() + seconds, codes={}, done=None)

    def _finish_test(self):
        t = self.test
        if not t or t["done"] or time.time() < t["end"]:
            return
        details = {}
        for d in self.view():
            if d["type"] in "IDS":
                codes = t["codes"].get(d["name"], [])
                good = len(codes) >= 5 and set(codes) == {"OK"}
                bad = sorted(set(codes) - {"OK"}) or ([] if good else ["TOO_FEW_READINGS"])
                details[d["name"]] = "PASS" if good else "FAIL: " + ", ".join(bad)
            else:
                details[d["name"]] = {"ok": "PASS", "fault": "FAIL"}.get(d["state"], "NOT CHECKED")
        values = list(details.values())
        result = ("FAIL" if any(v.startswith("FAIL") for v in values) else
                  "INCOMPLETE" if "NOT CHECKED" in values or not values else "PASS")
        t["done"] = dict(result=result, details=details)
        self._sql("INSERT INTO tests(at,result,details) VALUES(?,?,?)",
                  (time.time(), result, json.dumps(details)))

    def handle_packet(self, data, ip):
        """Follow one board at a time; another is accepted only after the first goes quiet."""
        with self.lock:
            if self.board_ip not in (None, ip) and time.time() - self.sample_at < 5:
                return None
            result = self.handle_line(data.decode(errors="replace"))
            if result is not None:
                self.board_ip = ip
            return result

    def _simulate(self):
        with self.lock:
            sim = [self.sim.get(p["name"]) for p in self.parts]
            i2c = [(p, s) for p, s in zip(self.parts, sim) if p["type"] == "I"]
            broken = {s for _, s in i2c}
            sda = int(bool(i2c) and "SDA line broken" not in broken)
            scl = int(bool(i2c) and "SCL line broken" not in broken)
            found = [p["arg"] for p, s in i2c if s in (None, "Connected")] if sda and scl else []
            reversed_ = [p["arg"] for p, s in i2c if s == "SDA/SCL swapped"] if sda and scl else []
            r = []
            for p, s in zip(self.parts, sim):
                if p["type"] == "D":
                    r.append(-1 if s == "Disconnected" else 1)
                elif p["type"] == "S":
                    r.append(-1 if s == "Signal wire pulled" else 1)
                else:
                    r.append(int(s == "Pressed"))
            self.handle_line(json.dumps(dict(cfg=command(self.parts, self.sda, self.scl, self.vcc_sense, self.gnd_sense)[0],
                                             sda=sda, scl=scl, found=found,
                                             reversed=reversed_, r=r,
                                             line=dict(sda_drive_low=1, scl_drive_low=1,
                                                       sda_released_high=sda, scl_released_high=scl),
                                             rail=dict(vcc_mv=3300, gnd_mv=0,
                                                       vcc_state="ok" if self.vcc_sense is not None else "unknown",
                                                       gnd_state="ok" if self.gnd_sense is not None else "unknown"))))

    def _encode_command(self, message):
        """Authenticate Wi-Fi commands; USB serial remains local and unauthenticated."""
        if self.port != WIFI:
            return message
        if not self.auth_token:
            self.error = "Wi-Fi commands are disabled: set WIRECHECK_WIFI_TOKEN"
            return None
        self.command_nonce = max(self.command_nonce + 1, int(time.time() * 1000))
        return signed_command(message.decode().rstrip("\r\n"), self.auth_token, self.command_nonce)

    def _take_outbox(self):
        with self.lock:
            out, self.outbox = self.outbox, []
            return out

    def _loop(self):
        link, link_port, next_sim, board = None, None, 0.0, None
        while True:
            try:
                if link and link_port != self.port:
                    link.close()
                    link, board = None, None
                if self.port == SIMULATOR:
                    self._take_outbox()
                    if time.time() >= next_sim:
                        next_sim = time.time() + 0.8
                        self._simulate()
                    time.sleep(0.1)
                elif self.port == WIFI:
                    if not link:
                        link, link_port = socket.socket(socket.AF_INET, socket.SOCK_DGRAM), WIFI
                        link.bind(("0.0.0.0", UDP_PORT))
                        link.settimeout(0.5)
                    if board:
                        for message in self._take_outbox():
                            encoded = self._encode_command(message)
                            if encoded:
                                link.sendto(encoded, board)
                    try:
                        data, sender = link.recvfrom(2048)
                        accepted = self.handle_packet(data, sender[0])
                        if accepted is not None:
                            board = sender
                        if accepted is False:
                            encoded = self._encode_command(command(self.parts, self.sda, self.scl, self.vcc_sense, self.gnd_sense)[1].encode())
                            if encoded:
                                link.sendto(encoded, sender)
                    except socket.timeout:
                        pass
                    if self.auth_token:
                        self.error = ""
                else:
                    if not link:
                        link, link_port = serial.Serial(self.port, 115200, timeout=0.5), self.port
                    for message in self._take_outbox():
                        link.write(message)
                    line = link.readline().decode(errors="replace").strip()
                    if line and self.handle_line(line) is False:
                        link.write(command(self.parts, self.sda, self.scl, self.vcc_sense, self.gnd_sense)[1].encode())
                    self.error = ""
            except (serial.SerialException, OSError) as exc:
                if link:
                    link.close()
                self.error, link = str(exc), None
                time.sleep(1)
            except Exception as exc:
                self.error = f"Internal error: {exc}"
                time.sleep(1)
            with self.lock:
                self._evaluate()
                self._finish_test()
