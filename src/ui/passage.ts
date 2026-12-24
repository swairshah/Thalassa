import { civil } from '../sim/defs';
import { channels, EXIT, type Passage, type Channel } from '../sim/passage';
import { dist, type Ship } from '../sim/types';

export function briefing(p: Passage, paused: boolean, following: boolean, pauseOnContact: boolean, detour = false) {
  const waiting = p.available.filter(s => !s.orders.length || s.orders[0]?.k === 'hold');
  const step = p.taken ? 'Board the captured merchant before it reaches the enemy anchorage.'
    : waiting.length ? 'Keep Paros. Deliver two grain ships to Naxos.'
    : 'Keep the merchants alive until they reach the gold ring.';
  return `<button class="report" data-act="grain" data-tip="Select all available grain merchants">
    <strong>${step}</strong><span>${p.delivered.size}/2 delivered · ${p.taken} taken · ${p.lost} lost</span></button>
    ${p.available.some(s => s.orders[0]?.k === 'move') ? `<button class="sail" data-act="followConvoy">${following ? 'Stop following' : detour ? 'Back to convoy' : 'Follow convoy'}</button>` : ''}
    ${paused ? `<label class="watch"><input type="checkbox" data-change="contact" ${pauseOnContact ? 'checked' : ''}> Pause on interception</label><button class="sail" data-act="pause">Resume · Space</button>` : ''}`;
}

export function plan(p: Passage, ships: Ship[]) {
  const grain = ships.filter(s => s.grain);
  const group = p.group(ships);
  const one = ships.length === 1 ? ships[0] : null;
  const guard = one && ['trader','boat','boarder'].includes(one.role) && dist(one, p.w.harbours[0]) <= 125 &&
    (one.marines ?? 0) < (one.role === 'boarder' ? 8 : 3)
    ? '<button class="deal" data-act="recruit" data-tip="One unit of swordsmen adds 3 boarding strength">Add swordsmen · 70 amber, 200 fish</button>' : '';
  if (!grain.length) return guard + (ships.some(s => !civil(s.role))
    ? '<button class="deal" data-act="mode" data-v="convoy">Convoy · drag over merchants</button>' : '');
  const route = (via: Channel) => {
    const { seconds, blocked } = p.preview(group, via);
    const label = via === 'north' ? 'North · shoals' : p.armed ? 'South · fort' : 'South · disarmed';
    const escort = group.length - grain.length - blocked.length;
    const warning = blocked.length ? `${blocked.map(s => `${s.name} (${s.cls.name})`).join(', ')} too deep · leave behind` : '';
    const hint = via === 'north' ? 'A boarding patrol crosses the shoals.' : p.armed ? 'The fort covers the approach.' : 'The fort has no working weapons.';
    return `<button class="deal route" data-act="route" data-v="${via}" data-tip="${hint}" data-split="${!!blocked.length}">
      <span>${label}</span><span>~${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}</span>
      <small>${grain.length} grain + ${escort} escort${escort === 1 ? '' : 's'}${warning ? `<br>${warning}` : ''}</small></button>`;
  };
  if (grain.every(s => s.orders[0]?.k === 'move')) {
    return `<p>Bound for Naxos · ${grain.length} grain</p><button class="deal" data-act="stop">Stop and replan</button>`;
  }
  return `${route('north')}${route('south')}${guard}
    ${ships.every(s => s.grain) ? '<button class="more" data-act="fleet">Select grain + warships</button>' : ''}`;
}

export function chart(p: Passage, g: CanvasRenderingContext2D, scale: number) {
  const at = (x: number) => (x + 500) * scale;
  g.save();
  for (const via of ['north','south'] as const) {
    g.beginPath();
    g.moveTo(at(p.w.harbours[0].dock.x), at(0));
    for (const q of channels[via]) g.lineTo(at(q.x), at(q.z));
    g.lineWidth = 5; g.setLineDash([10, 6]);
    g.strokeStyle = via === 'south' && p.armed ? '#a53922' : '#176475'; g.stroke();
  }
  g.setLineDash([]);
  g.strokeStyle = '#efbf54'; g.lineWidth = 6;
  g.beginPath(); g.arc(at(EXIT.x), at(EXIT.z), scale * 65, 0, 2 * Math.PI); g.stroke();
  g.font = 'bold 26px Georgia'; g.fillStyle = '#39271a'; g.textAlign = 'right';
  g.fillText('Naxos', at(EXIT.x), at(EXIT.z) - 35);
  for (const s of p.grain) if (s.alive) {
    g.beginPath(); g.arc(at(s.x), at(s.z), 11, 0, Math.PI * 2);
    g.strokeStyle = s.faction === 1 ? '#ffcc56' : '#ad2210'; g.lineWidth = 4; g.stroke();
  }
  g.restore();
}
