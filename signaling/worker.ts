/**
 * Optional Cloudflare Worker + Durable Object signaling server for free-tier internet room codes.
 * Deploy with: wrangler deploy
 *
 * wrangler.toml:
 *   name = "thalassa-signal"
 *   main = "signaling/worker.ts"
 *   compatibility_date = "2025-01-01"
 *   [[durable_objects.bindings]]
 *   name = "ROOMS"
 *   class_name = "RoomHub"
 *   [[migrations]]
 *   tag = "v1"
 *   new_sqlite_classes = ["RoomHub"]
 */

interface Env {
  ROOMS: DurableObjectNamespace;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.ROOMS.idFromName('global-hub');
    return env.ROOMS.get(id).fetch(request);
  },
};

export class RoomHub {
  private rooms = new Map<string, { host: WebSocket | null; guest: WebSocket | null }>();

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Thalassa WebRTC Signaling Worker', { status: 200 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    let joinedRoom: string | null = null;
    let role: 'host' | 'guest' | null = null;

    const send = (ws: WebSocket | null, obj: unknown) => {
      try { ws?.send(JSON.stringify(obj)); } catch { /* ignore */ }
    };

    const cleanup = () => {
      if (!joinedRoom) return;
      const r = this.rooms.get(joinedRoom);
      if (r) {
        const other = role === 'host' ? r.guest : r.host;
        send(other, { t: 'peer-left' });
        if (role === 'host') r.host = null;
        if (role === 'guest') r.guest = null;
        if (!r.host && !r.guest) this.rooms.delete(joinedRoom);
      }
      joinedRoom = null;
      role = null;
    };

    server.addEventListener('message', (ev) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }

      if (msg.t === 'create') {
        cleanup();
        let code = makeCode();
        while (this.rooms.has(code)) code = makeCode();
        this.rooms.set(code, { host: server, guest: null });
        joinedRoom = code;
        role = 'host';
        send(server, { t: 'created', room: code });
      } else if (msg.t === 'join') {
        cleanup();
        const code = String(msg.room ?? '').trim().toUpperCase();
        const r = this.rooms.get(code);
        if (!r || !r.host) return send(server, { t: 'error', message: `Room ${code} not found.` });
        if (r.guest) return send(server, { t: 'error', message: `Room ${code} is full.` });
        r.guest = server;
        joinedRoom = code;
        role = 'guest';
        send(server, { t: 'joined', room: code });
        send(r.host, { t: 'peer-joined' });
      } else if (msg.t === 'sdp' || msg.t === 'ice') {
        if (!joinedRoom) return;
        const r = this.rooms.get(joinedRoom);
        const other = role === 'host' ? r?.guest ?? null : r?.host ?? null;
        send(other, msg);
      }
    });

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);
    return new Response(null, { status: 101, webSocket: client });
  }
}
