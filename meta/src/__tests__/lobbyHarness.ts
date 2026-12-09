// What the lobby tests share on top of harness.ts: boarding a lobby, running
// its countdown out with every member's stream "open", and reading a member's
// ticket as their stream would.

import { CONFIG } from '@salvo/shared';
import type { LobbyRecord } from '../lobbyPort.js';
import { LOBBY_TIMING, type LobbyJoinResult } from '../lobbyService.js';
import { captain, stepLobbies, type MetaCopy, type World } from './harness.js';

export const COUNT = CONFIG.lobby.countdownMs;

export interface Member {
  ticket: string;
  you: string;
}

export interface MadeLobby {
  code: string;
  lobbyId: string;
  members: Member[];
}

export function recordOf(w: World, ticket: string): LobbyRecord {
  const record = w.lobbyStore.recordOf(w.lobbyStore.lobbyOf(ticket) ?? '');
  if (record === undefined) throw new Error('the ticket is aboard no lobby');
  return record;
}

export async function boarded(joining: Promise<LobbyJoinResult>): Promise<Member> {
  const joined = await joining;
  if (!joined.ok) throw new Error(`the join was refused: ${joined.refusal}`);
  return joined;
}

/** A lobby with a host and `n - 1` more captains aboard, in join order. */
export async function lobbyOf(w: World, copy: MetaCopy, n: number, prefix = ''): Promise<MadeLobby> {
  const host = await copy.lobbies.create(captain(`${prefix}HOST`));
  const record = recordOf(w, host.ticket);
  const members = [host];
  for (let i = 1; i < n; i++) members.push(await boarded(copy.lobbies.join(record.code, captain(`${prefix}CAP-${i}`))));
  return { code: record.code, lobbyId: record.id, members };
}

/** Every captain's stream "open": a read that vouches for them, as a copy's
 *  once-a-second re-read does — for an open lobby and for a started one. */
export async function vouch(w: World, ...tickets: string[]): Promise<void> {
  await w.lobbyStore.attend(tickets, LOBBY_TIMING.recordTtlMs, LOBBY_TIMING.markTtlMs);
}

/** The countdown runs out, every member's stream open the whole time. */
export async function runOut(w: World, members: Member[]): Promise<void> {
  w.clock.advance(COUNT);
  await vouch(w, ...members.map((m) => m.ticket));
}

/** A lobby of `n` whose host pressed start, with the countdown run out: the
 *  next lobby step starts it. */
export async function countedDown(w: World, copy: MetaCopy, n = 2, prefix = ''): Promise<MadeLobby> {
  const made = await lobbyOf(w, copy, n, prefix);
  if ((await copy.lobbies.startNow(made.members[0].ticket)) !== true) throw new Error('the start was not taken');
  await runOut(w, made.members);
  return made;
}

/** A lobby of `n` STARTED by a step on `copy`: a ready match, in line. */
export async function startedLobby(w: World, copy: MetaCopy, n = 2, prefix = ''): Promise<MadeLobby> {
  const made = await countedDown(w, copy, n, prefix);
  await stepLobbies(copy);
  return made;
}

/** A member's ticket as their stream would read it: `aboard`, `forming`,
 *  `gone`, or the outcome's own `seat` / `failed`. */
export async function lobbyTicket(w: World, ticket: string): Promise<string> {
  const { mark } = await w.lobbyStore.readByTicket(ticket);
  return mark.kind === 'outcome' ? mark.outcome.k : mark.kind;
}
