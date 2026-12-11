"""python -m unittest discover tests   (the serial test needs Linux or macOS)"""
import json
import hashlib
import hmac
import os
import socket
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from audio_detection import classify_buzzer_audio  # noqa: E402
from wirecheck_import import document_to_project, parse_wirecheck_text, project_to_document  # noqa: E402
from rules import command, diagnose, problems, signed_command, validate_project, validate_sample  # noqa: E402
from station import SIMULATOR, UDP_PORT, WIFI, Station  # noqa: E402
from logic_analyzer import analyze_capture, parse_capture_bytes  # noqa: E402

OLED, BMP = dict(name="OLED", type="I", arg=60), dict(name="BMP", type="I", arg=118)
PARTS = [OLED, BMP, dict(name="DHT", type="D", arg=4), dict(name="PIR", type="S", arg=32),
         dict(name="Btn", type="B", arg=13), dict(name="Buzz", type="Z", arg=25)]


def sample(sda=1, scl=1, found=(60, 118), rev=(), r=(0, 0, 1, 1, 0, 0), parts=PARTS, **extra):
    return dict(cfg=command(parts, 21, 22)[0], sda=sda, scl=scl, found=list(found),
                reversed=list(rev), r=list(r), **extra)


def codes(**kw):
    return [d["code"] for d in diagnose(PARTS, sample(**kw), 0)]


class Rules(unittest.TestCase):
    def test_each_type(self):
        self.assertEqual(codes(), ["OK", "OK", "OK", "OK", "RELEASED", "NEEDS_YOU"])
        self.assertEqual(codes(found=[118])[:2], ["DEVICE_SILENT", "OK"])
        self.assertEqual(codes(found=[118], rev=[60])[0], "SWAPPED")
        self.assertEqual(codes(found=[61])[0], "WRONG_ADDRESS")
        self.assertEqual(codes(found=[])[0], "NO_REPLY")
        self.assertEqual(codes(sda=0)[0], "SDA_LOW")
        self.assertEqual(codes(scl=0)[0], "SCL_LOW")
        self.assertEqual(codes(sda=0, scl=0)[0], "BUS_LOW")
        self.assertEqual(codes(r=(0, 0, 1, -1, 1, 0))[2:5], ["OK", "SIGNAL_FLOATING", "PRESSED"])
        self.assertEqual({d["code"] for d in diagnose(PARTS, None, 9)}, {"BOARD_SILENT"})

    def test_setup_mistakes(self):
        self.assertEqual(problems(PARTS, 21, 22), [])
        for bad in (dict(name="x", type="Z", arg=21), dict(name="x", type="I", arg=60),
                    dict(name="OLED", type="O", arg=26)):
            self.assertTrue(problems(PARTS + [bad], 21, 22), bad)

    def test_input_validation_and_authentication(self):
        self.assertEqual(validate_project(dict(sda=21, scl=22, parts=PARTS)), [])
        self.assertTrue(validate_project(dict(sda=21, scl=21, parts=PARTS)))
        self.assertTrue(validate_project(dict(sda=21, scl=22, parts=PARTS, token="private")))
        self.assertTrue(validate_project(dict(sda=21, scl=22,
                                              parts=[dict(name="x", type="Z", arg=25, extra=1)])))
        self.assertTrue(validate_project(dict(sda=21, scl=22, parts=[dict(name="x", type="Q", arg=4)])))
        self.assertIsNone(validate_sample(sample(), PARTS))
        self.assertIsNone(validate_sample(sample(gpio_pair=dict(result="separate", a=16, b=17, agreement=100)), PARTS))
        self.assertIsNone(validate_sample(sample(gpio_pair=dict(result="none", a=-1, b=-1, agreement=0)), PARTS))
        self.assertIsNotNone(validate_sample(sample(gpio_pair=dict(result="none", a=16, b=17, agreement=0)), PARTS))
        self.assertIsNotNone(validate_sample(sample(gpio_pair=dict(result="short", a=16, b=16, agreement=100)), PARTS))
        self.assertIsNotNone(validate_sample(dict(sample(), r=[1]), PARTS))
        rail = dict(vcc_mv=3300, gnd_mv=0, vcc_state="ok", gnd_state="ok")
        self.assertIsNone(validate_sample(sample(rail=rail), PARTS))
        self.assertIsNone(validate_sample(sample(rail=dict(rail, vcc_span_mv=-1)), PARTS))
        self.assertIsNotNone(validate_sample(sample(rail=dict(rail, vcc_span_mv=-2)), PARTS))
        self.assertIsNotNone(validate_sample(sample(rail=dict(rail, vcc_state="unsafe")), PARTS))
        self.assertNotEqual(command(PARTS, 21, 22)[0], command(PARTS, 21, 22, 32, 33)[0])
        wire = signed_command("T 5", "test-secret", 123)
        _, nonce, signature, payload = wire.decode().strip().split(" ", 3)
        expected = hmac.new(b"test-secret", f"{nonce}\n{payload}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(signature, expected)


class AudioClassifier(unittest.TestCase):
    def test_passive_active_and_silent(self):
        passive = [{"timestamp": i * 100, "rms": .01 if i < 3 else .08,
                    "peak_hz": (660 if i < 8 else 1250 if i < 13 else 2400),
                    "tone_660": .8 if i < 8 else .02, "tone_1250": .8 if 8 <= i < 13 else .02,
                    "tone_2400": .8 if i >= 13 else .02} for i in range(18)]
        active = [{"timestamp": i * 100, "rms": .01 if i < 3 else .08,
                   "peak_hz": 3100, "tone_660": .01, "tone_1250": .01, "tone_2400": .01} for i in range(18)]
        silent = [{"timestamp": i * 100, "rms": .003, "peak_hz": 0} for i in range(18)]
        self.assertEqual(classify_buzzer_audio(passive)["status"], "passive")
        self.assertEqual(classify_buzzer_audio(active)["status"], "active")
        self.assertEqual(classify_buzzer_audio(silent)["status"], "inconclusive")
        self.assertEqual(classify_buzzer_audio(passive)["label"], "likely passive")


class LogicAnalyzer(unittest.TestCase):
    def fixture(self, name):
        return (Path(__file__).parent / "fixtures" / name).read_bytes()

    def test_ack_fixture_and_quoted_csv_fields(self):
        rows = parse_capture_bytes(self.fixture("logic_analyzer_ack.csv"))
        result = analyze_capture(rows, [0x3C])
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["acked"], 2)
        self.assertEqual(result["frequency_hz"], 100000)

    def test_missing_address_fixture(self):
        result = analyze_capture(parse_capture_bytes(self.fixture("logic_analyzer_missing_address.csv")),
                                 [0x3C, 0x76])
        self.assertEqual(result["state"], "check")
        self.assertEqual(result["missing_addresses"], [0x76])

    def test_nack_fixture(self):
        result = analyze_capture(parse_capture_bytes(self.fixture("logic_analyzer_nack.csv")), [0x76])
        self.assertEqual(result["state"], "fault")
        self.assertEqual(result["nacked"], 1)

    def test_sda_and_scl_stuck_low_fixtures(self):
        sda = analyze_capture(parse_capture_bytes(self.fixture("logic_analyzer_sda_stuck_low.csv")))
        scl = analyze_capture(parse_capture_bytes(self.fixture("logic_analyzer_scl_stuck_low.csv")))
        self.assertEqual(sda["state"], "fault")
        self.assertTrue(sda["line"]["sda_stuck_low"])
        self.assertEqual(scl["state"], "fault")
        self.assertTrue(scl["line"]["scl_stuck_low"])

    def test_rejects_malformed_or_out_of_order_captures(self):
        for data in (
            b"", b"timestamp,address,direction,ack\n0,0x00,write,ACK\n",
            b'timestamp,address,direction,ack\n0,0x3c,write,"ACK\n',
            b"timestamp,sda,scl\n0,0,1\n\n1,1,1\n",
            b"timestamp,sda,scl\n1,0,1\n0,1,1\n",
            b"timestamp,address,direction,ack,frequency_hz\n0,0x3c,write,ACK,inf\n",
            b"timestamp,sda,scl\n0x10,0,1\n",
            b"timestamp,sda,scl,extra\n0,0,1,x\n",
            b"timestamp,address,direction,ack,frequency_hz\n0,0x3c,write,ACK,100000001\n",
            b"timestamp,sda,scl\n0,2,1\n",
        ):
            with self.subTest(data=data), self.assertRaises(ValueError):
                parse_capture_bytes(data)
        with self.assertRaises(ValueError):
            parse_capture_bytes(b"x" * (2 * 1024 * 1024 + 1))

    def test_capture_rejects_invalid_address(self):
        with self.assertRaises(ValueError):
            parse_capture_bytes(b"timestamp,address\n0,0x00\n")


class WirecheckImport(unittest.TestCase):
    def test_json_and_markdown_artifacts_feed_project_shape(self):
        document = {
            "format": "wirecheck.project", "version": 1,
            "board": {"sda": 21, "scl": 22},
            "components": [
                {"name": "OLED", "kind": "i2c", "address": "0x3c"},
                {"name": "Buzzer", "kind": "buzzer", "gpio": 25},
            ],
        }
        text = "Here is the generated design:\n```json\n" + json.dumps(document) + "\n```"
        project = parse_wirecheck_text(text)
        self.assertEqual(project, {"sda": 21, "scl": 22, "parts": [
            {"name": "OLED", "type": "I", "arg": 60},
            {"name": "Buzzer", "type": "Z", "arg": 25},
        ]})
        self.assertEqual(document_to_project(project_to_document(project)), project)

    def test_invalid_ai_artifact_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_wirecheck_text(json.dumps({"format": "wirecheck.project", "version": 1,
                                             "components": [{"name": "unsafe", "kind": "buzzer", "gpio": 21}]}))
        valid = {"format": "wirecheck.project", "version": 1,
                 "board": {"sda": 21, "scl": 22}, "components": []}
        with self.assertRaises(ValueError):
            parse_wirecheck_text(json.dumps(dict(valid, token="private")))
        with self.assertRaises(ValueError):
            parse_wirecheck_text("```json\n" + json.dumps(valid) + "\n```\n```json\n{}\n```")

    def test_boolean_version_and_oversized_import_are_rejected(self):
        document = {"format": "wirecheck.project", "version": True,
                    "board": {"sda": 21, "scl": 22}, "components": []}
        with self.assertRaises(ValueError):
            parse_wirecheck_text(json.dumps(document))
        from wirecheck_import import parse_wirecheck_bytes
        with self.assertRaises(ValueError):
            parse_wirecheck_bytes(b" " * (2 * 1024 * 1024 + 1))


def station():
    return Station(Path(tempfile.mkdtemp()) / "t.db", auth_token="test-secret")


class Behaviour(unittest.TestCase):
    def test_station_trigger_is_buzzer_only(self):
        st = station()
        st.configure(SIMULATOR, [dict(name="LED", type="O", arg=26)], 21, 22)
        self.assertFalse(st.trigger(0))
        self.assertEqual(st.outbox, [])
        st.configure(SIMULATOR, [dict(name="Buzz", type="Z", arg=25)], 21, 22)
        self.assertTrue(st.trigger(0))
        self.assertEqual(st.outbox, [b"T 0\n"])

    def test_simulator_reports_optional_rail_evidence(self):
        st = station()
        st.configure(SIMULATOR, [OLED], 21, 22, 32, 33)
        time.sleep(1.2)
        self.assertEqual(st.sample["rail"]["vcc_state"], "ok")
        self.assertEqual(st.sample["rail"]["gnd_state"], "ok")
        st.configure(SIMULATOR, [], 21, 22)

    def test_pair_rejects_occupied_and_queues_free_pair(self):
        st = station()
        st.configure(SIMULATOR, PARTS, 21, 22)
        self.assertFalse(st.probe_gpio_pair(21, 16))
        self.assertTrue(st.probe_gpio_pair(16, 17))
        self.assertEqual(st.gpio_pair_pending, (16, 17))
        st.configure(SIMULATOR, [], 21, 22)

    def test_simulator_manual_checks_and_report(self):
        st = station()
        st.configure(SIMULATOR, PARTS, 21, 22)
        time.sleep(2.2)
        st.start_test(6)
        time.sleep(6.5)
        self.assertEqual(st.test["done"]["result"], "INCOMPLETE")
        st.confirm("Buzz", True)
        st.sim["Btn"] = "Pressed"
        time.sleep(2)
        st.sim["Btn"] = "Released"
        time.sleep(2)
        self.assertEqual({d["state"] for d in st.view()}, {"ok"})
        st.start_test(6)
        time.sleep(6.5)
        self.assertEqual(st.test["done"]["result"], "PASS")
        st.sim["OLED"] = "This device disconnected"
        time.sleep(2.2)
        self.assertEqual([d["state"] for d in st.view()][:2], ["fault", "ok"])


@unittest.skipIf(os.name == "nt", "needs a pseudo-terminal")
class FakeSerialBoard(unittest.TestCase):
    def test_config_trigger_and_pair_over_serial(self):
        import pty
        import tty
        board, port = pty.openpty()
        tty.setraw(port)
        st = station()
        st.configure(os.ttyname(port), PARTS, 21, 22)
        time.sleep(0.8)
        os.write(board, b'boot noise\n{"cfg":0,"sda":0,"scl":0,"found":[],"reversed":[],"r":[]}\n')
        time.sleep(0.8)
        self.assertEqual(os.read(board, 300).decode(), command(PARTS, 21, 22)[1])
        for _ in range(2):
            os.write(board, (json.dumps(sample()) + "\n").encode())
            time.sleep(0.3)
        self.assertEqual(st.view()[0]["code"], "OK")
        st.trigger(5)
        time.sleep(0.8)
        self.assertEqual(os.read(board, 100), b"T 5\n")
        self.assertTrue(st.probe_gpio_pair(16, 17))
        time.sleep(0.4)
        self.assertEqual(os.read(board, 100), b"P 16 17\n")
        st.configure(SIMULATOR, [], 21, 22)


class FakeWifiBoard(unittest.TestCase):
    def test_config_and_pair_over_authenticated_udp(self):
        st = station()
        st.configure(WIFI, PARTS, 21, 22)
        board = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        board.settimeout(3)
        time.sleep(0.8)
        old = dict(cfg=0, sda=0, scl=0, found=[], reversed=[], r=[])
        board.sendto(json.dumps(old).encode(), ("127.0.0.1", UDP_PORT))
        wire = board.recvfrom(300)[0].decode().strip()
        _, nonce, signature, payload = wire.split(" ", 3)
        expected = hmac.new(b"test-secret", f"{nonce}\n{payload}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(signature, expected)
        self.assertEqual(payload + "\n", command(PARTS, 21, 22)[1])
        for _ in range(2):
            board.sendto(json.dumps(sample()) .encode(), ("127.0.0.1", UDP_PORT))
            time.sleep(0.3)
        self.assertEqual(st.view()[2]["code"], "OK")
        self.assertTrue(st.probe_gpio_pair(16, 17))
        time.sleep(0.5)
        pair_wire = board.recvfrom(300)[0].decode().strip()
        _, nonce, signature, payload = pair_wire.split(" ", 3)
        expected = hmac.new(b"test-secret", f"{nonce}\n{payload}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(signature, expected)
        self.assertEqual(payload, "P 16 17")
        st.configure(SIMULATOR, [], 21, 22)
        board.close()


if __name__ == "__main__":
    unittest.main()
