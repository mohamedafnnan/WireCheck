"""Local browser bridge for WireCheck's existing authenticated Wi-Fi UDP transport.

The bridge listens only on 127.0.0.1. It never exposes the Wi-Fi token to the
browser. The browser sends command payloads over a local WebSocket; this bridge
adds the existing HMAC-SHA256 envelope and monotonic nonce before forwarding to
the ESP32 over UDP port 4210.

Run from the project folder:
    WIRECHECK_WIFI_TOKEN='same-token-as-firmware' \
      .venv/bin/python tools/wirecheck_web_bridge.py
"""
import asyncio
import ipaddress
import json
import os
import secrets
import sys
import socket
import time
from pathlib import Path

from websockets.asyncio.server import serve

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from rules import signed_command

UDP_PORT = 4210
BRIDGE_HOST = "127.0.0.1"
BRIDGE_PORT = int(os.environ.get("WIRECHECK_WEB_BRIDGE_PORT", "8765"))
TOKEN = os.environ.get("WIRECHECK_WIFI_TOKEN", "")
ALLOWED_ORIGINS = {origin.strip() for origin in os.environ.get(
    "WIRECHECK_ALLOWED_ORIGINS",
    "https://mohamedafnnan.github.io, http://localhost:8501, http://127.0.0.1:8501",
).split(",") if origin.strip()}


def next_nonce(previous):
    return max(previous + 1, int(time.time() * 1000))


async def bridge_client(websocket):
    origin = getattr(getattr(websocket, "request", None), "headers", {}).get("Origin")
    if not origin or origin not in ALLOWED_ORIGINS:
        await websocket.send(json.dumps({"type": "error", "message": "Missing or disallowed browser origin."}))
        return
    if not TOKEN:
        await websocket.send(json.dumps({"type": "error", "message": "WIRECHECK_WIFI_TOKEN is not set."}))
        return
    udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    udp.setblocking(False)
    loop = asyncio.get_running_loop()
    target = None
    nonce = int(time.time() * 1000)
    session = secrets.token_urlsafe(24)
    authenticated = False
    await websocket.send(json.dumps({"type": "ready", "session": session}))

    async def receive_board():
        while True:
            data, sender = await loop.sock_recvfrom(udp, 2048)
            if target and sender[0] == target[0]:
                await websocket.send(json.dumps({"type": "line", "line": data.decode(errors="replace")}))

    receiver = None
    try:
        async for raw in websocket:
            try:
                message = json.loads(raw)
            except (TypeError, ValueError):
                await websocket.send(json.dumps({"type": "error", "message": "Invalid bridge message."}))
                continue
            kind = message.get("type")
            if kind == "connect":
                if message.get("session") != session:
                    await websocket.send(json.dumps({"type": "error", "message": "Invalid bridge session."}))
                    continue
                authenticated = True
                try:
                    host = str(message.get("ip", ""))
                    ipaddress.ip_address(host)
                except ValueError:
                    await websocket.send(json.dumps({"type": "error", "message": "Enter a valid ESP32 IP address."}))
                    continue
                target = (host, UDP_PORT)
                if receiver is None:
                    receiver = asyncio.create_task(receive_board())
                await websocket.send(json.dumps({"type": "connected", "host": host, "port": UDP_PORT}))
            elif kind == "command":
                if not authenticated or message.get("session") != session:
                    await websocket.send(json.dumps({"type": "error", "message": "Bridge session is not authenticated."}))
                    continue
                if target is None:
                    await websocket.send(json.dumps({"type": "error", "message": "Connect an ESP32 IP first."}))
                    continue
                payload = str(message.get("payload", "")).rstrip("\r\n")
                if not payload or "\n" in payload or "\r" in payload:
                    await websocket.send(json.dumps({"type": "error", "message": "Invalid command payload."}))
                    continue
                nonce = next_nonce(nonce)
                packet = signed_command(payload, TOKEN, nonce)
                await loop.sock_sendto(udp, packet, target)
            else:
                await websocket.send(json.dumps({"type": "error", "message": "Unknown bridge message type."}))
    finally:
        if receiver:
            receiver.cancel()
        udp.close()


async def main():
    if not TOKEN:
        raise SystemExit("Set WIRECHECK_WIFI_TOKEN before starting the browser bridge.")
    print(f"WireCheck bridge listening on ws://{BRIDGE_HOST}:{BRIDGE_PORT}")
    print("The bridge is localhost-only; it forwards authenticated UDP to the ESP32.")
    async with serve(bridge_client, BRIDGE_HOST, BRIDGE_PORT):
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
