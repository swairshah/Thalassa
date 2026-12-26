/**
 * Zero-dependency WebSocket room-code signaling server for Thalassa P2P multiplayer.
 * Only relays SDP offers/answers and ICE candidates between two peers in a room;
 * all gameplay traffic flows peer-to-peer over WebRTC DataChannels.
 *
 * Run locally:  node signaling/server.mjs
 * Env:          PORT=8787 node signaling/server.mjs
 */
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const MAX_FRAME_BYTES = 64 * 1024;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode() {
  let s = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s;
}

/** Minimal RFC 6455 WebSocket frame encoder (server -> client, unmasked). */
function encodeFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendJson(socket, obj) {
  if (!socket.destroyed && socket.writable) {
    socket.write(encodeFrame(JSON.stringify(obj)));
  }
}

export function createSignalingServer() {
  /** @type {Map<string, { host: import('node:net').Socket | null, guest: import('node:net').Socket | null }>} */
  const rooms = new Map();

  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Thalassa WebRTC Signaling Server');
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) return socket.destroy();
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    let buf = Buffer.alloc(0);
    /** @type {string | null} */
    let joinedRoom = null;
    /** @type {'host' | 'guest' | null} */
    let role = null;

    const peerOf = () => {
      if (!joinedRoom) return null;
      const room = rooms.get(joinedRoom);
      if (!room) return null;
      return role === 'host' ? room.guest : room.host;
    };

    const cleanup = () => {
      if (!joinedRoom) return;
      const room = rooms.get(joinedRoom);
      if (room) {
        const other = peerOf();
        if (other) sendJson(other, { t: 'peer-left' });
        if (role === 'host') room.host = null;
        if (role === 'guest') room.guest = null;
        if (!room.host && !room.guest) rooms.delete(joinedRoom);
      }
      joinedRoom = null;
      role = null;
    };

    const handleMessage = (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

      if (msg.t === 'create') {
        cleanup();
        let code = typeof msg.room === 'string' && /^[A-Z0-9]{4,10}$/.test(msg.room.toUpperCase())
          ? msg.room.toUpperCase()
          : makeCode();
        while (rooms.has(code)) code = makeCode();
        rooms.set(code, { host: socket, guest: null });
        joinedRoom = code;
        role = 'host';
        sendJson(socket, { t: 'created', room: code });
      } else if (msg.t === 'join') {
        cleanup();
        const code = String(msg.room || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room || !room.host) {
          sendJson(socket, { t: 'error', message: `Room ${code} not found.` });
          return;
        }
        if (room.guest) {
          sendJson(socket, { t: 'error', message: `Room ${code} is full.` });
          return;
        }
        room.guest = socket;
        joinedRoom = code;
        role = 'guest';
        sendJson(socket, { t: 'joined', room: code });
        sendJson(room.host, { t: 'peer-joined' });
      } else if (msg.t === 'sdp' || msg.t === 'ice') {
        const other = peerOf();
        if (other) sendJson(other, msg);
      }
    };

    socket.on('data', (chunk) => {
      if (buf.length + chunk.length > MAX_FRAME_BYTES * 2) {
        cleanup();
        socket.destroy();
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const b0 = buf[0];
        const b1 = buf[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          const bigLen = buf.readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_FRAME_BYTES)) {
            cleanup();
            socket.destroy();
            return;
          }
          len = Number(bigLen);
          offset = 10;
        }
        if (len > MAX_FRAME_BYTES) {
          cleanup();
          socket.destroy();
          return;
        }
        const need = offset + (masked ? 4 : 0) + len;
        if (buf.length < need) return;

        let payload = buf.subarray(offset + (masked ? 4 : 0), need);
        if (masked) {
          const mask = buf.subarray(offset, offset + 4);
          const unmasked = Buffer.alloc(len);
          for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
          payload = unmasked;
        }
        buf = buf.subarray(need);

        if (opcode === 0x8) {
          cleanup();
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          // Ping -> Pong
          socket.write(encodeFrame(payload.toString('utf8'), 0xA));
          continue;
        }
        if (opcode === 0x1) {
          handleMessage(payload.toString('utf8'));
        }
      }
    });

    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createSignalingServer();
  server.listen(PORT, () => {
    console.log(`Thalassa signaling server listening on ws://localhost:${PORT}`);
  });
}
