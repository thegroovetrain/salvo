// THE SHIP PICKER (Story 13.5; site/picker/). Structure and behavior only: the
// window keeps one size for every ship, Confirm saves the four setup keys,
// Cancel / X / Esc save nothing, an empty callsign saves, and every number in
// the stat table is the game's own (compared against calling the game's
// functions here, never a literal). No copy, no ruled number is pinned.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  CONFIG,
  HORN_IDS,
  INDEX_IDS,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  effectiveStats,
  turretMounts,
  turretStation,
  type ShipClassId,
} from '@salvo/shared';
import { shownDamage } from '../util/shownDamage.js';
import { CLASS_KEY, NAME_KEY } from '../util/savedSetup.js';
import { HORN_KEY, SHIFT_KEY } from '../site/picker/setup.js';
import { bowToStern, turretGroups } from '../site/picker/sheet.js';
import { listKeyTarget, openPicker, type PickerHandle } from '../site/picker/index.js';

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const e = document.querySelector<T>(sel);
  if (e === null) throw new Error(`missing ${sel}`);
  return e;
};

function storage(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) as string;
    out[k] = localStorage.getItem(k);
  }
  return out;
}

/** Every fixed box's inline size, and the table's row count. */
function boxes(): string[] {
  const sized = [...document.querySelectorAll<HTMLElement>('#front-ship-picker, #front-ship-picker [style]')];
  return [
    ...sized.map((e) => `${e.id || e.className}:${e.style.width}x${e.style.height}`),
    `rows:${document.querySelectorAll('#front-ship-picker-detail tr').length}`,
  ];
}

function setSelect(id: string, value: string): void {
  const s = $<HTMLSelectElement>(id);
  s.value = value;
  s.dispatchEvent(new Event('change'));
}

function other<T>(all: readonly T[], cur: T): T {
  return all.find((x) => x !== cur) as T;
}

/** Change every part of the setup in the open window. */
function changeEverything(): void {
  const name = $<HTMLInputElement>('#front-ship-picker-name');
  name.value = 'ZED';
  name.dispatchEvent(new Event('input'));
  const detail = $('#front-ship-picker-detail');
  $(`#front-ship-picker-ship [data-class="${other(SHIP_CLASS_IDS, detail.dataset.class as ShipClassId)}"]`).click();
  setSelect('#front-ship-picker-special', other(SHIFT_IDS, $<HTMLSelectElement>('#front-ship-picker-special').value as never));
  setSelect('#front-ship-picker-horn', other(HORN_IDS, $<HTMLSelectElement>('#front-ship-picker-horn').value as never));
}

let opener: HTMLButtonElement;
let handle: PickerHandle | null = null;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(NAME_KEY, 'RORY');
  localStorage.setItem(CLASS_KEY, SHIP_CLASS_IDS[0]);
  opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
});

afterEach(() => {
  handle?.close();
  handle = null;
  document.body.innerHTML = '';
});

describe('the ship picker window', () => {
  it('opens one window; a second open returns it', () => {
    handle = openPicker();
    expect(openPicker()).toBe(handle);
    expect(document.querySelectorAll('#front-ship-picker')).toHaveLength(1);
    expect($('#front-ship-picker').getAttribute('role')).toBe('dialog');
  });

  it('keeps every box the same size for every ship', () => {
    handle = openPicker();
    const first = boxes();
    expect(first.length).toBeGreaterThan(8);
    for (const id of SHIP_CLASS_IDS) {
      $(`#front-ship-picker-ship [data-class="${id}"]`).click();
      expect($('#front-ship-picker-detail').dataset.class).toBe(id);
      expect(boxes()).toEqual(first);
    }
  });

  it('opens on the saved setup', () => {
    localStorage.setItem(SHIFT_KEY, SHIFT_IDS[1]);
    localStorage.setItem(HORN_KEY, HORN_IDS[1]);
    handle = openPicker();
    expect($<HTMLInputElement>('#front-ship-picker-name').value).toBe('RORY');
    expect($('#front-ship-picker-detail').dataset.class).toBe(SHIP_CLASS_IDS[0]);
    expect($<HTMLSelectElement>('#front-ship-picker-special').value).toBe(SHIFT_IDS[1]);
    expect($<HTMLSelectElement>('#front-ship-picker-horn').value).toBe(HORN_IDS[1]);
    expect($(`#front-ship-picker-ship [data-class="${SHIP_CLASS_IDS[0]}"]`).getAttribute('aria-selected')).toBe('true');
  });
});

describe('saving', () => {
  it('Confirm writes the four keys, closes and calls onSaved', () => {
    const onSaved = vi.fn();
    handle = openPicker({ onSaved });
    changeEverything();
    const cls = $('#front-ship-picker-detail').dataset.class;
    const shift = $<HTMLSelectElement>('#front-ship-picker-special').value;
    const horn = $<HTMLSelectElement>('#front-ship-picker-horn').value;
    $('#front-ship-picker-confirm').click();
    expect(localStorage.getItem(NAME_KEY)).toBe('ZED');
    expect(localStorage.getItem(CLASS_KEY)).toBe(cls);
    expect(localStorage.getItem(SHIFT_KEY)).toBe(shift);
    expect(localStorage.getItem(HORN_KEY)).toBe(horn);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(document.getElementById('front-ship-picker')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('an empty callsign saves as empty', () => {
    handle = openPicker();
    const name = $<HTMLInputElement>('#front-ship-picker-name');
    name.value = '';
    name.dispatchEvent(new Event('input'));
    $('#front-ship-picker-confirm').click();
    expect(localStorage.getItem(NAME_KEY)).toBe('');
  });

  const closers: Record<string, () => void> = {
    Cancel: () => $('#front-ship-picker-cancel').click(),
    X: () => $('#front-ship-picker-close').click(),
    Esc: () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  };
  for (const [how, close] of Object.entries(closers)) {
    it(`${how} saves nothing, the horn included, and returns focus`, () => {
      const onSaved = vi.fn();
      handle = openPicker({ onSaved });
      const before = storage();
      changeEverything();
      close();
      expect(storage()).toEqual(before);
      expect(onSaved).not.toHaveBeenCalled();
      expect(document.getElementById('front-ship-picker')).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  }
});

describe('keyboard', () => {
  it('arrows move the pick through the list, wrapping', () => {
    const ids = SHIP_CLASS_IDS;
    expect(listKeyTarget('ArrowDown', ids, ids[ids.length - 1])).toBe(ids[0]);
    expect(listKeyTarget('ArrowUp', ids, ids[0])).toBe(ids[ids.length - 1]);
    expect(listKeyTarget('End', ids, ids[0])).toBe(ids[ids.length - 1]);
    expect(listKeyTarget('x', ids, ids[0])).toBeNull();
    handle = openPicker();
    const row = $(`#front-ship-picker-ship [data-class="${ids[0]}"]`);
    expect(document.activeElement).toBe(row);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect($('#front-ship-picker-detail').dataset.class).toBe(ids[1]);
    expect(document.activeElement).toBe($(`#front-ship-picker-ship [data-class="${ids[1]}"]`));
  });

  it('Tab wraps inside the window', () => {
    handle = openPicker();
    const confirm = $('#front-ship-picker-confirm');
    confirm.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    confirm.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect($('#front-ship-picker').contains(document.activeElement)).toBe(true);
  });
});

describe('the stat table is the game’s own numbers', () => {
  for (const id of SHIP_CLASS_IDS) {
    it(`${id}: the five stats are effectiveStats, damage is shownDamage at Power base`, () => {
      handle = openPicker();
      $(`#front-ship-picker-ship [data-class="${id}"]`).click();
      const stats = effectiveStats(CONFIG.shipClasses[id]);
      for (const k of INDEX_IDS) expect($(`[data-stat="${k}"]`).textContent).toBe(String(stats[k]));
      const pct = (shownDamage(stats.equipment.mainBattery.damage, CONFIG.index.base) / stats.maxHp) * 100;
      expect($('[data-damage]').textContent?.startsWith(pct.toFixed(1))).toBe(true);
      const facings = [...document.querySelectorAll<HTMLElement>('[data-turrets]')].map((e) => e.dataset.turrets);
      expect(facings).toEqual(turretGroups(id).map((g) => g.facing));
    });

    it(`${id}: turrets read bow to stern, every mount counted once`, () => {
      const order = bowToStern(id);
      const xs = order.map((i) => turretStation(id, i).x);
      expect(xs).toEqual([...xs].sort((a, b) => b - a));
      const mounts = turretMounts(id);
      const seen: string[] = [];
      for (const i of order) if (!seen.includes(mounts[i].facing)) seen.push(mounts[i].facing);
      const groups = turretGroups(id);
      expect(groups.map((g) => g.facing)).toEqual(seen);
      expect(groups.flatMap((g) => g.guns)).toEqual(
        seen.flatMap((f) => order.filter((i) => mounts[i].facing === f).map((i) => mounts[i].guns)),
      );
    });
  }
});
