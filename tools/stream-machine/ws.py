"""A small WebSocket (RFC 6455), both ends, because Python does not come with one.

The app connects out to Twitch and the tip services with it, and the overlays' browser sources connect in with it. A
WebSocket is used for the overlays, rather than a long-running request, because a browser only keeps a handful of those
open to one address, and a stream can easily have more overlays than that."""
import base64
import hashlib
import os
import socket
import ssl
import struct
import threading
from urllib.parse import urlsplit

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
TEXT, BINARY, CLOSE, PING, PONG = 1, 2, 8, 9, 10
LIMIT = 4 * 1024 * 1024


class Closed(Exception):
    """The connection has ended, whether politely or not."""

    def __init__(self, code=1006, reason=""):
        super().__init__(f"connection closed ({code}) {reason}".strip())
        self.code, self.reason = code, reason


def accept_key(key):
    # The WebSocket handshake is defined with SHA-1. Nothing is protected by it.
    return base64.b64encode(hashlib.sha1((key + GUID).encode(), usedforsecurity=False).digest()).decode()


def frame(opcode, payload, masked):
    head = bytearray([0x80 | opcode])
    length = len(payload)
    bit = 0x80 if masked else 0
    if length < 126:
        head.append(bit | length)
    elif length < 65536:
        head.append(bit | 126)
        head += struct.pack(">H", length)
    else:
        head.append(bit | 127)
        head += struct.pack(">Q", length)
    if masked:
        mask = os.urandom(4)
        head += mask
        payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    return bytes(head) + payload


class WebSocket:
    def __init__(self, reader, writer, sock, masked):
        self.reader, self.writer, self.sock, self.masked = reader, writer, sock, masked
        self.lock = threading.Lock()
        self.closed = False

    def settimeout(self, seconds):
        self.sock.settimeout(seconds)

    def _exact(self, count):
        data = b""
        while len(data) < count:
            part = self.reader.read(count - len(data))
            if not part:
                raise Closed()
            data += part
        return data

    def _frame(self):
        first, second = self._exact(2)
        length = second & 0x7F
        if length == 126:
            length = struct.unpack(">H", self._exact(2))[0]
        elif length == 127:
            length = struct.unpack(">Q", self._exact(8))[0]
        if length > LIMIT:
            raise Closed(1009, "message too large")
        mask = self._exact(4) if second & 0x80 else None
        payload = self._exact(length)
        if mask:
            payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        return bool(first & 0x80), first & 0x0F, payload

    def recv(self):
        """The next text message. Pings are answered here. Raises Closed when there will be no more, which includes
        nothing arriving within the socket's timeout."""
        parts, size = [], 0
        try:
            while True:
                final, opcode, payload = self._frame()
                if opcode == PING:
                    self._send(PONG, payload)
                elif opcode == PONG:
                    pass
                elif opcode == CLOSE:
                    code = struct.unpack(">H", payload[:2])[0] if len(payload) >= 2 else 1005
                    reason = payload[2:].decode("utf-8", "replace")
                    self.close()
                    raise Closed(code, reason)
                else:
                    parts.append(payload)
                    size += len(payload)
                    if size > LIMIT:
                        raise Closed(1009, "message too large")
                    if final:
                        return b"".join(parts).decode("utf-8", "replace")
        except (OSError, ValueError) as error:
            raise Closed(1006, str(error)) from None

    def _send(self, opcode, payload):
        with self.lock:
            if self.closed:
                raise Closed()
            try:
                self.writer.write(frame(opcode, payload, self.masked))
                self.writer.flush()
            except (OSError, ValueError) as error:
                raise Closed(1006, str(error)) from None

    def send(self, text):
        self._send(TEXT, text.encode("utf-8"))

    def ping(self):
        self._send(PING, b"")

    def close(self, code=1000):
        with self.lock:
            if self.closed:
                return
            self.closed = True
            try:
                self.writer.write(frame(CLOSE, struct.pack(">H", code), self.masked))
                self.writer.flush()
            except (OSError, ValueError):
                pass
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        if self.masked:                 # one this end opened, so this end tidies it away
            try:
                self.sock.close()
            except OSError:
                pass


def connect(url, timeout=15):
    """Open a WebSocket to a ws:// or wss:// address."""
    parts = urlsplit(url)
    if parts.scheme not in ("ws", "wss") or not parts.hostname:
        raise ValueError("not a WebSocket address")
    port = parts.port or (443 if parts.scheme == "wss" else 80)
    sock = socket.create_connection((parts.hostname, port), timeout=timeout)
    try:
        if parts.scheme == "wss":
            secure = ssl.create_default_context()
            secure.minimum_version = ssl.TLSVersion.TLSv1_2
            sock = secure.wrap_socket(sock, server_hostname=parts.hostname)
        key = base64.b64encode(os.urandom(16)).decode()
        path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        host = parts.hostname if parts.port is None else f"{parts.hostname}:{port}"
        sock.sendall((f"GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: StreamMachine\r\n\r\n").encode())
        reader = sock.makefile("rb")
        status = reader.readline(4096).decode("latin1").split()
        headers = {}
        while True:
            line = reader.readline(8192).decode("latin1").strip()
            if not line:
                break
            name, _, value = line.partition(":")
            headers[name.strip().lower()] = value.strip()
        if len(status) < 2 or status[1] != "101":
            # The path can hold a token, so it stays out of the message.
            raise Closed(1002, f"{parts.hostname} answered {status[1] if len(status) > 1 else 'nothing'} instead of opening")
        if headers.get("sec-websocket-accept") != accept_key(key):
            raise Closed(1002, "the answer did not match the request")
        return WebSocket(reader, sock.makefile("wb"), sock, masked=True)
    except BaseException:
        sock.close()
        raise
