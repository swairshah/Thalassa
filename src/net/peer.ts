import type { ReliableMsg, StateMsg } from './protocol';

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type PeerState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed';

export interface PeerHandlers {
  onState: (state: PeerState) => void;
  onReliable: (msg: ReliableMsg) => void;
  onStateMsg: (msg: StateMsg) => void;
  onIceCandidate?: (candidate: RTCIceCandidateInit) => void;
}

/**
 * WebRTC peer connection wrapper with two data channels:
 * - `reliable`: ordered, guaranteed delivery for lobby, commands, and events.
 * - `state`: unordered, zero-retransmit for latest world state snapshots.
 */
export class P2PPeer {
  readonly pc: RTCPeerConnection;
  private reliable: RTCDataChannel | null = null;
  private stateCh: RTCDataChannel | null = null;
  private closed = false;
  private pendingIce: RTCIceCandidateInit[] = [];
  private remoteSet = false;
  state: PeerState = 'new';

  constructor(
    readonly isHost: boolean,
    private handlers: PeerHandlers,
    iceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS,
  ) {
    this.pc = new RTCPeerConnection({ iceServers });

    this.pc.onicecandidate = (ev) => {
      if (ev.candidate && this.handlers.onIceCandidate) {
        this.handlers.onIceCandidate(ev.candidate.toJSON());
      }
    };

    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === 'connected') this.setState('connected');
      else if (s === 'connecting') this.setState('connecting');
      else if (s === 'disconnected' || s === 'closed') this.setState('disconnected');
      else if (s === 'failed') this.setState('failed');
    };

    if (isHost) {
      this.attachReliable(this.pc.createDataChannel('reliable', { ordered: true }));
      this.attachState(this.pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 }));
    } else {
      this.pc.ondatachannel = (ev) => {
        if (ev.channel.label === 'reliable') this.attachReliable(ev.channel);
        else if (ev.channel.label === 'state') this.attachState(ev.channel);
      };
    }
  }

  private setState(next: PeerState) {
    if (this.state === next || this.closed) return;
    this.state = next;
    this.handlers.onState(next);
  }

  private attachReliable(ch: RTCDataChannel) {
    this.reliable = ch;
    ch.onopen = () => this.setState('connected');
    ch.onclose = () => this.setState('disconnected');
    ch.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ReliableMsg;
        this.handlers.onReliable(msg);
      } catch {
        // Ignore malformed packets.
      }
    };
  }

  private attachState(ch: RTCDataChannel) {
    this.stateCh = ch;
    ch.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as StateMsg;
        this.handlers.onStateMsg(msg);
      } catch {
        // Ignore malformed snapshots.
      }
    };
  }

  get open(): boolean {
    return !this.closed && this.reliable?.readyState === 'open';
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.setState('connecting');
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    return this.pc.localDescription!.toJSON();
  }

  async acceptOfferAndCreateAnswer(offer: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
    this.setState('connecting');
    await this.pc.setRemoteDescription(offer);
    this.remoteSet = true;
    await this.flushIce();
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return this.pc.localDescription!.toJSON();
  }

  async acceptAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    await this.pc.setRemoteDescription(answer);
    this.remoteSet = true;
    await this.flushIce();
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.remoteSet) {
      this.pendingIce.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(candidate);
    } catch {
      // Late or duplicate candidates can safely be ignored.
    }
  }

  private async flushIce() {
    const queued = this.pendingIce.splice(0);
    for (const c of queued) {
      try {
        await this.pc.addIceCandidate(c);
      } catch {
        // Ignore.
      }
    }
  }

  /** Wait until ICE gathering finishes (or timeout) so the full SDP can be copy-pasted with zero server. */
  waitForIceGathering(timeoutMs = 3500): Promise<RTCSessionDescriptionInit> {
    if (this.pc.iceGatheringState === 'complete') {
      return Promise.resolve(this.pc.localDescription!.toJSON());
    }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.pc.removeEventListener('icegatheringstatechange', onChange);
        resolve(this.pc.localDescription!.toJSON());
      };
      const onChange = () => {
        if (this.pc.iceGatheringState === 'complete') done();
      };
      const timer = setTimeout(done, timeoutMs);
      this.pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  sendReliable(msg: ReliableMsg): boolean {
    if (!this.reliable || this.reliable.readyState !== 'open') return false;
    this.reliable.send(JSON.stringify(msg));
    return true;
  }

  sendState(msg: StateMsg): boolean {
    const ch = this.stateCh?.readyState === 'open' ? this.stateCh : this.reliable;
    if (!ch || ch.readyState !== 'open') return false;
    // Skip frame if send buffer is backed up so latency stays low.
    if (ch.bufferedAmount > 64 * 1024) return false;
    ch.send(JSON.stringify(msg));
    return true;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.reliable?.close(); } catch { /* ignore */ }
    try { this.stateCh?.close(); } catch { /* ignore */ }
    try { this.pc.close(); } catch { /* ignore */ }
    this.state = 'disconnected';
  }
}

/** Encode an SDP offer/answer into a compact copyable invite code. */
export function encodeDirectCode(sdp: RTCSessionDescriptionInit): string {
  const json = JSON.stringify({ t: sdp.type, s: sdp.sdp });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'THAL-' + btoa(bin);
}

/** Decode a copyable direct invite/answer code back into an RTCSessionDescriptionInit. */
export function decodeDirectCode(code: string): RTCSessionDescriptionInit {
  const clean = code.trim().replace(/^THAL-/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { t: RTCSdpType; s: string };
  if (!parsed.t || !parsed.s) throw new Error('Invalid invite code');
  return { type: parsed.t, sdp: parsed.s };
}
