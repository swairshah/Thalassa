import type { FactionId, SimEvent } from '../sim/types';
import type { World } from '../sim/world';
import { applyCommand } from './commands';
import { decodeDirectCode, encodeDirectCode, P2PPeer, type PeerState } from './peer';
import type { NetCommand, ReliableMsg, SignalMsg, StateMsg, WorldSnapshot } from './protocol';
import { captureSnapshot, filterEventsForGuest } from './snapshot';

export type SessionRole = 'host' | 'guest';
export type SessionStatus =
  | 'idle'
  | 'signaling'
  | 'waiting'
  | 'connecting'
  | 'lobby'
  | 'playing'
  | 'disconnected'
  | 'error';

export interface LobbyInfo {
  scenarioId: string;
  hostName: string;
  guestName: string;
  hostReady: boolean;
  guestReady: boolean;
}

export interface SessionCallbacks {
  onStatus: (status: SessionStatus, detail?: string) => void;
  onLobby: (lobby: LobbyInfo) => void;
  onStart: (info: { scenarioId: string; seed: number; localFaction: FactionId }) => void;
  onSnapshot: (snap: WorldSnapshot) => void;
  onEvents: (events: SimEvent[]) => void;
  onCommand: (cmd: NetCommand, from: FactionId) => void;
  onDisconnect: (reason: string) => void;
}

const SIGNAL_KEY = 'thalassa.signalUrl';
export const DEFAULT_SIGNAL_URL = 'ws://localhost:8787';

export function savedSignalUrl(): string {
  try {
    return localStorage.getItem(SIGNAL_KEY) || DEFAULT_SIGNAL_URL;
  } catch {
    return DEFAULT_SIGNAL_URL;
  }
}

export function saveSignalUrl(url: string) {
  try {
    localStorage.setItem(SIGNAL_KEY, url.trim() || DEFAULT_SIGNAL_URL);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Coordinates a 2-player Host-Authoritative WebRTC multiplayer session.
 * Supports both:
 *  - Room-code matchmaking via a lightweight WebSocket signaling server.
 *  - Zero-server direct invite/answer copy-paste codes.
 */
export class MultiplayerSession {
  role: SessionRole = 'host';
  status: SessionStatus = 'idle';
  roomCode = '';
  directCode = '';
  rttMs: number | null = null;
  localFaction: FactionId = 1;
  readonly guestFaction: FactionId = 2;

  lobby: LobbyInfo = {
    scenarioId: 'mp-strait',
    hostName: 'Host',
    guestName: '',
    hostReady: true,
    guestReady: false,
  };

  private peer: P2PPeer | null = null;
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSeq = 0;
  private snapSeq = 0;
  private lastRecvSeq = -1;
  private snapTickCounter = 0;
  private fogTickCounter = 0;

  constructor(private cb: SessionCallbacks) {}

  get active(): boolean {
    return this.status !== 'idle' && this.status !== 'disconnected' && this.status !== 'error';
  }

  get inGame(): boolean {
    return this.status === 'playing';
  }

  private setStatus(s: SessionStatus, detail?: string) {
    this.status = s;
    this.cb.onStatus(s, detail);
  }

  // ---------- Room Code Signaling Mode

  hostWithRoom(signalUrl: string, scenarioId: string, playerName = 'Host') {
    this.close();
    this.role = 'host';
    this.localFaction = 1;
    this.lobby = { scenarioId, hostName: playerName, guestName: '', hostReady: true, guestReady: false };
    this.setStatus('signaling', 'Connecting to room server...');

    const ws = this.openSignal(signalUrl, () => {
      this.sendSignal({ t: 'create' });
    });

    ws.onmessage = async (ev) => {
      const msg = this.parseSignal(ev.data);
      if (!msg) return;
      if (msg.t === 'created') {
        this.roomCode = msg.room;
        this.setStatus('waiting', `Room ${msg.room} created. Waiting for opponent...`);
      } else if (msg.t === 'peer-joined') {
        this.setStatus('connecting', 'Opponent joined. Establishing P2P link...');
        this.createPeer(true, true);
        const offer = await this.peer!.createOffer();
        this.sendSignal({ t: 'sdp', sdp: offer });
      } else if (msg.t === 'sdp' && msg.sdp.type === 'answer') {
        await this.peer?.acceptAnswer(msg.sdp);
      } else if (msg.t === 'ice') {
        await this.peer?.addIceCandidate(msg.candidate);
      } else if (msg.t === 'error') {
        this.setStatus('error', msg.message);
      }
    };
  }

  joinWithRoom(signalUrl: string, roomCode: string, playerName = 'Guest') {
    this.close();
    this.role = 'guest';
    this.localFaction = this.guestFaction;
    this.roomCode = roomCode.trim().toUpperCase();
    this.lobby.guestName = playerName;
    this.setStatus('signaling', `Joining room ${this.roomCode}...`);

    const ws = this.openSignal(signalUrl, () => {
      this.sendSignal({ t: 'join', room: this.roomCode });
    });

    ws.onmessage = async (ev) => {
      const msg = this.parseSignal(ev.data);
      if (!msg) return;
      if (msg.t === 'joined') {
        this.setStatus('connecting', 'Room found. Connecting peer-to-peer...');
        this.createPeer(false, true);
      } else if (msg.t === 'sdp' && msg.sdp.type === 'offer') {
        if (!this.peer) this.createPeer(false, true);
        const answer = await this.peer!.acceptOfferAndCreateAnswer(msg.sdp);
        this.sendSignal({ t: 'sdp', sdp: answer });
      } else if (msg.t === 'ice') {
        await this.peer?.addIceCandidate(msg.candidate);
      } else if (msg.t === 'error') {
        this.setStatus('error', msg.message);
      }
    };
  }

  // ---------- Zero-Server Direct Invite Code Mode

  async hostDirect(scenarioId: string, playerName = 'Host'): Promise<string> {
    this.close();
    this.role = 'host';
    this.localFaction = 1;
    this.lobby = { scenarioId, hostName: playerName, guestName: '', hostReady: true, guestReady: false };
    this.setStatus('connecting', 'Gathering network addresses...');
    this.createPeer(true, false);
    await this.peer!.createOffer();
    const gathered = await this.peer!.waitForIceGathering();
    this.directCode = encodeDirectCode(gathered);
    this.setStatus('waiting', 'Send the invite code to your opponent, then paste their reply code.');
    return this.directCode;
  }

  async joinDirect(offerCode: string, playerName = 'Guest'): Promise<string> {
    this.close();
    this.role = 'guest';
    this.localFaction = this.guestFaction;
    this.lobby.guestName = playerName;
    this.setStatus('connecting', 'Reading invite code...');
    const offer = decodeDirectCode(offerCode);
    this.createPeer(false, false);
    await this.peer!.acceptOfferAndCreateAnswer(offer);
    const gathered = await this.peer!.waitForIceGathering();
    this.directCode = encodeDirectCode(gathered);
    this.setStatus('waiting', 'Send this reply code back to the host to complete connection.');
    return this.directCode;
  }

  async acceptDirectAnswer(answerCode: string): Promise<void> {
    if (!this.peer || this.role !== 'host') throw new Error('No direct host session active');
    const answer = decodeDirectCode(answerCode);
    this.setStatus('connecting', 'Connecting to opponent...');
    await this.peer.acceptAnswer(answer);
  }

  // ---------- Lobby & Match Control

  setScenario(scenarioId: string) {
    if (this.role !== 'host') return;
    this.lobby.scenarioId = scenarioId;
    this.broadcastLobby();
    this.cb.onLobby({ ...this.lobby });
  }

  setGuestReady(ready: boolean) {
    if (this.role !== 'guest') return;
    this.lobby.guestReady = ready;
    this.peer?.sendReliable({ t: 'ready', ready });
    this.cb.onLobby({ ...this.lobby });
  }

  startMatch(seed = (Date.now() & 0x7fffffff) || 1) {
    if (this.role !== 'host' || !this.peer?.open) return;
    this.snapSeq = 0;
    this.snapTickCounter = 0;
    this.fogTickCounter = 0;
    this.peer.sendReliable({
      t: 'start',
      scenarioId: this.lobby.scenarioId,
      seed,
      guestFaction: this.guestFaction,
    });
    this.setStatus('playing', 'Match live');
    this.cb.onStart({ scenarioId: this.lobby.scenarioId, seed, localFaction: 1 });
  }

  // ---------- In-Game Sync

  sendCommand(cmd: NetCommand): boolean {
    if (this.role !== 'guest' || !this.inGame) return false;
    return this.peer?.sendReliable({ t: 'cmd', cmd }) ?? false;
  }

  /** Called on the Host after each simulation step. */
  onHostStep(w: World, stepEvents: SimEvent[]) {
    if (this.role !== 'host' || !this.inGame || !this.peer?.open) return;
    const filtered = filterEventsForGuest(w, this.guestFaction, stepEvents);
    if (filtered.length) {
      this.peer.sendReliable({ t: 'events', events: filtered });
    }
    this.snapTickCounter++;
    // Stream snapshots at ~10 Hz (every 2 simulation ticks at 20 Hz) for smooth interpolation & low bandwidth.
    if (this.snapTickCounter >= 2 || this.snapSeq === 0 || w.over) {
      this.snapTickCounter = 0;
      const includeFog = this.snapSeq === 0 || this.fogTickCounter % 4 === 0;
      this.fogTickCounter++;
      const snap = captureSnapshot(w, this.guestFaction, ++this.snapSeq, includeFog);
      this.peer.sendState({ t: 'snap', snap });
    }
  }

  /** Apply an incoming guest command directly to the authoritative Host World. */
  applyGuestCommand(w: World, cmd: NetCommand): boolean {
    return applyCommand(w, this.guestFaction, cmd);
  }

  // ---------- Internals

  private openSignal(url: string, onOpen: () => void): WebSocket {
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = onOpen;
    ws.onerror = () => {
      if (this.status === 'signaling' || this.status === 'waiting') {
        this.setStatus('error', `Could not reach signaling server at ${url}. Start it or use Direct Invite (No Server).`);
      }
    };
    ws.onclose = () => {
      if (this.status === 'signaling' || this.status === 'waiting') {
        this.setStatus('disconnected', 'Signaling connection closed.');
      }
    };
    return ws;
  }

  private sendSignal(msg: SignalMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private parseSignal(data: unknown): SignalMsg | null {
    try {
      return JSON.parse(String(data)) as SignalMsg;
    } catch {
      return null;
    }
  }

  private createPeer(isHost: boolean, trickle: boolean) {
    this.peer?.close();
    this.peer = new P2PPeer(isHost, {
      onIceCandidate: trickle ? (candidate) => this.sendSignal({ t: 'ice', candidate }) : undefined,
      onState: (st) => this.handlePeerState(st),
      onReliable: (msg) => this.handleReliable(msg),
      onStateMsg: (msg) => this.handleStateMsg(msg),
    });
  }

  private handlePeerState(st: PeerState) {
    if (st === 'connected') {
      // Once P2P DataChannel is open, signaling WebSocket is no longer needed.
      try { this.ws?.close(); } catch { /* ignore */ }
      this.ws = null;
      this.startPings();
      if (this.role === 'host') {
        this.setStatus('lobby', 'Opponent connected');
        this.broadcastLobby();
      } else {
        this.setStatus('lobby', 'Connected to host');
        this.peer?.sendReliable({ t: 'hello', name: this.lobby.guestName || 'Guest', version: '0.8' });
      }
    } else if (st === 'disconnected' || st === 'failed') {
      const wasPlaying = this.status === 'playing' || this.status === 'lobby';
      this.stopPings();
      this.setStatus('disconnected', st === 'failed' ? 'P2P connection failed (strict NAT or firewall)' : 'Opponent disconnected');
      if (wasPlaying) this.cb.onDisconnect(st === 'failed' ? 'Connection failed' : 'Opponent disconnected');
    }
  }

  private handleReliable(msg: ReliableMsg) {
    switch (msg.t) {
      case 'hello':
        if (this.role === 'host') {
          this.lobby.guestName = msg.name;
          this.lobby.guestReady = true;
          this.broadcastLobby();
          this.cb.onLobby({ ...this.lobby });
        }
        break;
      case 'lobby':
        if (this.role === 'guest') {
          this.lobby = {
            scenarioId: msg.scenarioId,
            hostName: msg.hostName,
            guestName: msg.guestName ?? this.lobby.guestName,
            hostReady: msg.hostReady,
            guestReady: msg.guestReady,
          };
          this.cb.onLobby({ ...this.lobby });
        }
        break;
      case 'ready':
        if (this.role === 'host') {
          this.lobby.guestReady = msg.ready;
          this.broadcastLobby();
          this.cb.onLobby({ ...this.lobby });
        }
        break;
      case 'start':
        if (this.role === 'guest') {
          this.lastRecvSeq = -1;
          this.localFaction = msg.guestFaction;
          this.setStatus('playing', 'Match live');
          this.cb.onStart({ scenarioId: msg.scenarioId, seed: msg.seed, localFaction: msg.guestFaction });
        }
        break;
      case 'cmd':
        if (this.role === 'host' && this.inGame) {
          this.cb.onCommand(msg.cmd, this.guestFaction);
        }
        break;
      case 'events':
        if (this.role === 'guest' && this.inGame) {
          this.cb.onEvents(msg.events);
        }
        break;
      case 'ping':
        this.peer?.sendReliable({ t: 'pong', id: msg.id, sentAt: msg.sentAt });
        break;
      case 'pong':
        this.rttMs = Math.max(1, Math.round(performance.now() - msg.sentAt));
        break;
      case 'leave':
        this.close();
        this.cb.onDisconnect('Opponent left the match');
        break;
    }
  }

  private handleStateMsg(msg: StateMsg) {
    if (this.role !== 'guest' || !this.inGame) return;
    if (msg.t === 'snap') {
      if (msg.snap.seq <= this.lastRecvSeq) return;
      this.lastRecvSeq = msg.snap.seq;
      this.cb.onSnapshot(msg.snap);
    }
  }

  private broadcastLobby() {
    this.peer?.sendReliable({
      t: 'lobby',
      scenarioId: this.lobby.scenarioId,
      hostName: this.lobby.hostName,
      guestName: this.lobby.guestName || undefined,
      hostReady: this.lobby.hostReady,
      guestReady: this.lobby.guestReady,
    });
  }

  private startPings() {
    this.stopPings();
    this.pingTimer = setInterval(() => {
      this.peer?.sendReliable({ t: 'ping', id: ++this.pingSeq, sentAt: performance.now() });
    }, 2000);
  }

  private stopPings() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  leave() {
    this.peer?.sendReliable({ t: 'leave' });
    this.close();
  }

  close() {
    this.stopPings();
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    this.peer?.close();
    this.peer = null;
    this.roomCode = '';
    this.directCode = '';
    this.rttMs = null;
    this.lastRecvSeq = -1;
    this.status = 'idle';
  }
}
