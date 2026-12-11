"""Regression checks for the browser bridge's authenticated UDP forwarding path."""
import asyncio
import hashlib
import hmac
import json
import socket
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools import wirecheck_web_bridge as bridge  # noqa: E402


class FakeWebSocket:
    def __init__(self, messages, origin=None):
        self.messages = iter(json.dumps(message) for message in messages)
        self.sent = []
        self.request = type("Request", (), {"headers": {"Origin": origin} })()

    def __aiter__(self):
        return self

    async def __anext__(self):
        try:
            value = self.messages.__anext__
        except AttributeError:
            try:
                return next(self.messages)
            except StopIteration:
                raise StopAsyncIteration
        return await value()

    async def send(self, message):
        self.sent.append(json.loads(message))


class BrowserBridgeForwarding(unittest.IsolatedAsyncioTestCase):
    async def test_commands_are_signed_forwarded_with_monotonic_nonces(self):
        token = "wirecheck-bridge-test-key"
        board = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        board.bind(("127.0.0.1", 0))
        board.settimeout(2)
        port = board.getsockname()[1]
        browser = FakeWebSocket([])
        try:
            with patch.object(bridge, "TOKEN", token), patch.object(bridge, "UDP_PORT", port):
                async def messages():
                    while not browser.sent:
                        await asyncio.sleep(0)
                    session = browser.sent[0]["session"]
                    for message in (
                        {"type": "connect", "ip": "127.0.0.1", "session": session},
                        {"type": "command", "payload": "C 123 21 22 I:60", "session": session},
                        {"type": "command", "payload": "P 16 17", "session": session},
                    ):
                        yield json.dumps(message)
                browser.messages = messages()
                await bridge.bridge_client(browser)
            packets = [board.recvfrom(2048)[0].decode().strip() for _ in range(2)]
        finally:
            board.close()

        decoded = []
        nonces = []
        for packet in packets:
            prefix, nonce, signature, payload = packet.split(" ", 3)
            self.assertEqual(prefix, "A")
            expected = hmac.new(
                token.encode(), f"{nonce}\n{payload}".encode(), hashlib.sha256
            ).hexdigest()
            self.assertTrue(hmac.compare_digest(signature, expected))
            nonces.append(int(nonce))
            decoded.append(payload)

        self.assertEqual(decoded, ["C 123 21 22 I:60", "P 16 17"])
        self.assertLess(nonces[0], nonces[1])
        self.assertIn({"type": "connected", "host": "127.0.0.1", "port": port}, browser.sent)
        self.assertNotIn(token, json.dumps(browser.sent))

    async def test_command_without_session_is_rejected(self):
        browser = FakeWebSocket([{"type": "command", "payload": "T 1"}])
        with patch.object(bridge, "TOKEN", "secret"):
            await bridge.bridge_client(browser)
        self.assertTrue(any("not authenticated" in item.get("message", "") for item in browser.sent))


if __name__ == "__main__":
    unittest.main()
