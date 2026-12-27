import type { Ship } from '../sim/types';

// Keep controls, decoded portraits and scroll positions alive during live stat updates.
export function updatePanel(container: HTMLElement, markup: string) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  reconcile(container, template.content);
}

function reconcile(parent: Node, next: Node) {
  let old = parent.firstChild;
  for (const child of Array.from(next.childNodes)) {
    const after = old?.nextSibling ?? null;
    if (!old || old.nodeName !== child.nodeName) parent.insertBefore(child, old);
    else if (old instanceof Element && child instanceof Element) {
      if (!old.isEqualNode(child)) {
        for (const name of old.getAttributeNames()) if (!child.hasAttribute(name)) old.removeAttribute(name);
        for (const attr of child.attributes) if (old.getAttribute(attr.name) !== attr.value) old.setAttribute(attr.name, attr.value);
        reconcile(old, child);
      }
      old = after;
    } else {
      if (old.nodeValue !== child.nodeValue) old.nodeValue = child.nodeValue;
      old = after;
    }
  }
  while (old) { const tail = old.nextSibling; parent.removeChild(old); old = tail; }
}

export function purpose(ship: Ship, passage: boolean) {
  if (ship.grain) return passage ? 'Deliver sealed grain to Naxos' : 'Deliver sealed grain across the islands';
  return {
    boat: 'Gather fish and amber',
    trader: 'Haul goods and supply forts',
    scout: passage ? 'Scout and thin enemy crews' : 'Scout ahead and screen boats',
    boarder: 'Board ships and storm harbours',
    ram: 'Ram exposed flanks',
    bomber: 'Bombard ships from range',
    siege: 'Break fortress weapons',
    flagship: 'Lead the fleet and cover escorts',
    fire: 'Set ships ablaze at close range',
    monster: 'Hunt isolated ships',
  }[ship.role];
}
