import { MP_SCENARIOS } from '../net/scenarios';
import { MultiplayerSession, savedSignalUrl, saveSignalUrl, type LobbyInfo, type SessionStatus } from '../net/session';

export interface LobbyHost {
  session: MultiplayerSession;
  onClose: () => void;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class MultiplayerLobby {
  private el: HTMLElement;
  private mode: 'room' | 'direct' = 'room';
  private tab: 'host' | 'join' = 'host';
  private statusText = 'Pick a map and host a room, or join a friend’s room code.';
  private errorText = '';
  private signalUrl = savedSignalUrl();
  private scenarioId = MP_SCENARIOS[0].id;
  private joinRoom = '';
  private offerInput = '';
  private answerInput = '';
  private generatedCode = '';
  private copied = false;
  private open = false;

  constructor(private host: LobbyHost) {
    this.el = document.createElement('div');
    this.el.id = 'mp-lobby';
    this.el.className = 'modal hide';
    document.getElementById('ui')!.appendChild(this.el);

    this.el.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-mp]');
      if (!btn) return;
      void this.handle(btn.dataset.mp!, btn.dataset.v ?? '');
    });

    this.el.addEventListener('input', (ev) => {
      const inp = ev.target as HTMLInputElement | HTMLTextAreaElement;
      if (inp.name === 'signalUrl') { this.signalUrl = inp.value; saveSignalUrl(inp.value); }
      else if (inp.name === 'joinRoom') this.joinRoom = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      else if (inp.name === 'offerInput') this.offerInput = inp.value;
      else if (inp.name === 'answerInput') this.answerInput = inp.value;
    });

    this.el.addEventListener('change', (ev) => {
      const sel = ev.target as HTMLSelectElement;
      if (sel.name === 'scenario') {
        this.scenarioId = sel.value;
        if (this.host.session.role === 'host' && this.host.session.active) {
          this.host.session.setScenario(sel.value);
        }
        this.render();
      }
    });
  }

  show() {
    this.open = true;
    this.errorText = '';
    this.el.classList.remove('hide');
    this.render();
  }

  hide() {
    this.open = false;
    this.el.classList.add('hide');
  }

  onStatus(status: SessionStatus, detail?: string) {
    if (status === 'error') {
      this.errorText = detail || 'Connection error';
    } else {
      this.errorText = '';
      if (detail) this.statusText = detail;
    }
    if (status === 'playing') this.hide();
    else if (this.open) this.render();
  }

  onLobby(lobby: LobbyInfo) {
    this.scenarioId = lobby.scenarioId;
    if (this.open) this.render();
  }

  private async handle(action: string, value: string) {
    const sess = this.host.session;
    this.errorText = '';
    try {
      switch (action) {
        case 'close':
          if (sess.active && !sess.inGame) sess.close();
          this.generatedCode = '';
          this.hide();
          this.host.onClose();
          break;
        case 'mode':
          if (sess.active && !sess.inGame) sess.close();
          this.generatedCode = '';
          this.mode = value === 'direct' ? 'direct' : 'room';
          this.statusText = this.mode === 'room'
            ? 'Host a room to get a 6-character code, or enter a friend’s code.'
            : 'Zero-server mode: exchange invite & reply codes directly over chat.';
          this.render();
          break;
        case 'tab':
          if (sess.active && !sess.inGame) sess.close();
          this.generatedCode = '';
          this.tab = value === 'join' ? 'join' : 'host';
          this.render();
          break;
        case 'hostRoom':
          saveSignalUrl(this.signalUrl);
          sess.hostWithRoom(this.signalUrl, this.scenarioId, 'Greek Admiral');
          this.render();
          break;
        case 'joinRoom':
          if (!this.joinRoom.trim()) { this.errorText = 'Enter a room code first.'; this.render(); return; }
          saveSignalUrl(this.signalUrl);
          sess.joinWithRoom(this.signalUrl, this.joinRoom, 'Persian Admiral');
          this.render();
          break;
        case 'hostDirect':
          this.generatedCode = await sess.hostDirect(this.scenarioId, 'Greek Admiral');
          this.render();
          break;
        case 'acceptAnswer':
          if (!this.answerInput.trim()) { this.errorText = 'Paste the guest reply code first.'; this.render(); return; }
          await sess.acceptDirectAnswer(this.answerInput);
          this.render();
          break;
        case 'joinDirect':
          if (!this.offerInput.trim()) { this.errorText = 'Paste the host invite code first.'; this.render(); return; }
          this.generatedCode = await sess.joinDirect(this.offerInput, 'Persian Admiral');
          this.render();
          break;
        case 'copy': {
          const text = value === 'room' ? sess.roomCode : this.generatedCode;
          if (text) {
            await navigator.clipboard?.writeText(text).catch(() => {});
            this.copied = true;
            this.render();
            setTimeout(() => { this.copied = false; if (this.open) this.render(); }, 1500);
          }
          break;
        }
        case 'start':
          sess.startMatch();
          break;
        case 'cancel':
          sess.close();
          this.generatedCode = '';
          this.statusText = 'Disconnected. Host or join another room.';
          this.render();
          break;
      }
    } catch (err) {
      this.errorText = err instanceof Error ? err.message : String(err);
      this.render();
    }
  }

  private render() {
    const sess = this.host.session;
    const connected = sess.status === 'lobby';
    const busy = sess.status === 'signaling' || sess.status === 'waiting' || sess.status === 'connecting';
    const scenario = MP_SCENARIOS.find((m) => m.id === this.scenarioId) ?? MP_SCENARIOS[0];

    let body = '';
    if (connected) {
      body = `
        <div class="mp-card">
          <div class="mp-players">
            <div><span class="mp-dot p1"></span><b>Host · Greeks</b><span>${esc(sess.lobby.hostName)}</span></div>
            <div><span class="mp-dot p2"></span><b>Guest · Persians</b><span>${esc(sess.lobby.guestName || 'Connected')}</span></div>
          </div>
          <label class="mp-field">Map
            ${sess.role === 'host'
              ? `<select name="scenario">${MP_SCENARIOS.map((m) => `<option value="${m.id}" ${m.id === this.scenarioId ? 'selected' : ''}>${esc(m.title)}</option>`).join('')}</select>`
              : `<strong>${esc(scenario.title)}</strong>`}
          </label>
          <p class="mp-brief">${esc(scenario.brief)}</p>
          <div class="row">
            ${sess.role === 'host'
              ? `<button class="main" data-mp="start">Start Match</button>`
              : `<span class="mp-wait">Waiting for host to start the match…</span>`}
            <button data-mp="cancel">Disconnect</button>
          </div>
        </div>`;
    } else {
      const modeTabs = `
        <div class="mp-seg">
          <button class="${this.mode === 'room' ? 'on' : ''}" data-mp="mode" data-v="room">Room Code</button>
          <button class="${this.mode === 'direct' ? 'on' : ''}" data-mp="mode" data-v="direct">Direct Invite (No Server)</button>
        </div>
        <div class="mp-seg">
          <button class="${this.tab === 'host' ? 'on' : ''}" data-mp="tab" data-v="host">Host Game</button>
          <button class="${this.tab === 'join' ? 'on' : ''}" data-mp="tab" data-v="join">Join Game</button>
        </div>`;

      if (this.mode === 'room') {
        body = `${modeTabs}
          <div class="mp-card">
            ${this.tab === 'host' ? `
              <label class="mp-field">Map
                <select name="scenario">${MP_SCENARIOS.map((m) => `<option value="${m.id}" ${m.id === this.scenarioId ? 'selected' : ''}>${esc(m.title)}</option>`).join('')}</select>
              </label>
              <p class="mp-brief">${esc(scenario.brief)}</p>
              ${sess.roomCode ? `
                <div class="mp-code-box">
                  <span>Room Code</span>
                  <strong class="num">${esc(sess.roomCode)}</strong>
                  <button data-mp="copy" data-v="room">${this.copied ? 'Copied!' : 'Copy'}</button>
                </div>
                <div class="row"><button data-mp="cancel">Cancel Room</button></div>
              ` : `
                <div class="row"><button class="main" data-mp="hostRoom" ${busy ? 'disabled' : ''}>Create Room</button></div>
              `}
            ` : `
              <label class="mp-field">Room Code
                <input name="joinRoom" value="${esc(this.joinRoom)}" placeholder="e.g. K7M9P2" autocomplete="off" spellcheck="false" />
              </label>
              <div class="row">
                <button class="main" data-mp="joinRoom" ${busy ? 'disabled' : ''}>Join Room</button>
                ${busy ? `<button data-mp="cancel">Cancel</button>` : ''}
              </div>
            `}
            <label class="mp-field mp-small">Signaling server (WebSocket)
              <input name="signalUrl" value="${esc(this.signalUrl)}" placeholder="ws://localhost:8787" spellcheck="false" />
            </label>
          </div>`;
      } else {
        body = `${modeTabs}
          <div class="mp-card">
            ${this.tab === 'host' ? `
              <label class="mp-field">Map
                <select name="scenario">${MP_SCENARIOS.map((m) => `<option value="${m.id}" ${m.id === this.scenarioId ? 'selected' : ''}>${esc(m.title)}</option>`).join('')}</select>
              </label>
              ${this.generatedCode ? `
                <label class="mp-field">1. Send this invite code to your opponent
                  <textarea readonly rows="3">${esc(this.generatedCode)}</textarea>
                </label>
                <div class="row"><button data-mp="copy" data-v="direct">${this.copied ? 'Copied!' : 'Copy Invite Code'}</button></div>
                <label class="mp-field">2. Paste their reply code here
                  <textarea name="answerInput" rows="3" placeholder="THAL-...">${esc(this.answerInput)}</textarea>
                </label>
                <div class="row">
                  <button class="main" data-mp="acceptAnswer">Connect</button>
                  <button data-mp="cancel">Reset</button>
                </div>
              ` : `
                <p class="mp-brief">Works over the internet with zero servers. Share the invite code over Discord/chat and paste back your opponent’s reply.</p>
                <div class="row"><button class="main" data-mp="hostDirect" ${busy ? 'disabled' : ''}>Create Invite Code</button></div>
              `}
            ` : `
              <label class="mp-field">1. Paste host’s invite code
                <textarea name="offerInput" rows="3" placeholder="THAL-...">${esc(this.offerInput)}</textarea>
              </label>
              <div class="row"><button class="main" data-mp="joinDirect" ${busy ? 'disabled' : ''}>Generate Reply Code</button></div>
              ${this.generatedCode ? `
                <label class="mp-field">2. Send this reply code back to the host
                  <textarea readonly rows="3">${esc(this.generatedCode)}</textarea>
                </label>
                <div class="row">
                  <button data-mp="copy" data-v="direct">${this.copied ? 'Copied!' : 'Copy Reply Code'}</button>
                  <button data-mp="cancel">Cancel</button>
                </div>
              ` : ''}
            `}
          </div>`;
      }
    }

    this.el.innerHTML = `
      <div class="slab mp-slab">
        <header class="mp-head">
          <h2>Multiplayer · P2P WebRTC</h2>
          <button data-mp="close" aria-label="Close">Close</button>
        </header>
        <p class="mp-status ${this.errorText ? 'bad' : ''}">${esc(this.errorText || this.statusText)}</p>
        ${body}
      </div>`;
  }
}
