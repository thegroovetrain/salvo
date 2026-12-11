// THE PER-IP CREATE THROTTLE (Story 7-8, Eric ruling 2026-08-27; ruling 8 of
// 2026-10-02: lobby creation shares the bucket with Solo vs AI) — moved from
// the game server (rooms/soloThrottle.ts + createThrottle.ts) with the doors it
// guards (Story 13.3, AC 7). THE POLICY IS UNCHANGED:
//
//   WHAT IS METERED   the two requests that start something on one captain's
//                     say-so: `POST /queue/join` with kind 'vsai' (a full
//                     simulating match per request) and `POST /lobby/create`. They share ONE bucket
//                     per address. A join by code and a resume are not metered.
//   THE QUEUE JOIN    (kind 'casual') has its OWN bucket and its own limit (epic-13 amendment
//                     14 b, Eric 2026-12-08: "queue join should certainly be
//                     limited" — 20 per minute per address): the same gate,
//                     window, address rule and "a refusal records nothing",
//                     under a different key. A match start never spends a join
//                     and a join never spends a match start.
//   THE LIMIT         HC_SOLO_CREATE_LIMIT admitted creates per address per
//                     rolling window. A legitimate player starts one match per
//                     match: the countdown, some play, the results and a trip
//                     back through the home screen sit between two creates.
//   WHEN IT RUNS      AFTER the dev key and the protocol gate, so only a
//                     request that would otherwise start a match uses quota.
//   A REFUSAL RECORDS NOTHING: metering refusals would let a flood keep a
//                     shared address (a NAT) locked out forever.
//
// WHAT CHANGED IS WHERE THE COUNT LIVES: in Redis (countersPort.ts), so every
// Meta API copy shares one count — a browser's requests land on whichever copy
// the platform picks.
//
// THE CALLER'S ADDRESS is Express's `req.ip` under `trust proxy` set to the
// EXACT number of proxies in front of this program (HC_PROXY_HOPS, app.ts).
// With one trusted proxy that is the RIGHTMOST `X-Forwarded-For` entry — the
// one the platform's edge appended, which nothing a client sends can displace
// (a forged header only ever grows to its LEFT). With none (local), the header
// is ignored and the address is the socket's own. A client can never pick its
// bucket by sending a header.

import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { COUNTER_KEYS, type CountersPort } from './countersPort.js';
import type { LogFields } from './log.js';

/** Rolling window the per-address count is measured over. */
export const SOLO_CREATE_WINDOW_MS = 60_000;
/** Admitted creates one address may make per window (HC_SOLO_CREATE_LIMIT
 *  overrides it — see resolveSoloCreateLimit). */
export const SOLO_CREATE_DEFAULT_LIMIT = 6;

/** Admitted queue joins one address may make per window (HC_QUEUE_JOIN_LIMIT
 *  overrides it — see resolveQueueJoinLimit). Epic-13 amendment 14 (b). */
export const QUEUE_JOIN_DEFAULT_LIMIT = 20;

function resolveLimit(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

/**
 * Resolve HC_SOLO_CREATE_LIMIT. A non-negative integer is honored; `'0'`
 * DISABLES the throttle (the load test's whole job is to spike creates from
 * one address, and a local stack's browsers all share one address). Absent,
 * empty or invalid falls back to the default — fail CLOSED to the throttle,
 * never open: a typo in a setting must not silently remove the flood guard.
 */
export function resolveSoloCreateLimit(raw: string | undefined): number {
  return resolveLimit(raw, SOLO_CREATE_DEFAULT_LIMIT);
}

/** Resolve HC_QUEUE_JOIN_LIMIT — HC_SOLO_CREATE_LIMIT's convention exactly:
 *  `'0'` is off; absent, empty or invalid is the default. */
export function resolveQueueJoinLimit(raw: string | undefined): number {
  return resolveLimit(raw, QUEUE_JOIN_DEFAULT_LIMIT);
}

/** An address as Express prints one: v4, v6, or v4-mapped v6. Anything else
 *  never names a key. */
const ADDRESS = /^[0-9A-Fa-f:.]{2,64}$/;

/** The bucket a request counts against, or null when it has no usable
 *  address. Pure over `req.ip`. */
export function throttleAddress(ip: string | undefined): string | null {
  return ip !== undefined && ADDRESS.test(ip) ? ip : null;
}

/** Entries in a raw `X-Forwarded-For` value (0 for none). Observability only:
 *  the count is what an operator needs to check HC_PROXY_HOPS against the real
 *  platform, without ever recording the header itself. */
export function forwardedEntryCount(header: string | string[] | undefined): number {
  const raw = Array.isArray(header) ? header.join(',') : header;
  return raw === undefined || raw.trim() === '' ? 0 : raw.split(',').length;
}

/** True = this request may go ahead. Rejects only when Redis cannot be asked. */
export type CreateGate = (req: Request) => Promise<boolean>;

/** No throttle at all (a test of something else, or the limit set to 0). */
export const openGate: CreateGate = () => Promise.resolve(true);

export interface ThrottleLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface CreateGateDeps {
  counters: CountersPort;
  /** 0 = the throttle is off. */
  limit: number;
  log: ThrottleLog;
  windowMs?: number;
  /** The bucket an address counts against; the default is the match-start
   *  bucket solo and lobby create share. */
  key?: (address: string) => string;
  /** Names this gate in its log lines; the default is the create throttle's. */
  event?: string;
}

/**
 * The gate the solo and lobby-create doors ask. One line is logged for the
 * FIRST create this copy admits and for EVERY refusal — the forwarded-header
 * entry count and the address the bucket was keyed on — so the trust model
 * above can be read off a real platform's log.
 */
export function createGate(deps: CreateGateDeps): CreateGate {
  const { counters, limit, log } = deps;
  if (limit === 0) return openGate;
  const windowMs = deps.windowMs ?? SOLO_CREATE_WINDOW_MS;
  const key = deps.key ?? COUNTER_KEYS.createThrottle;
  const event = deps.event ?? 'door.throttle';
  let warnedNoAddress = false;
  let loggedFirstAdmit = false;
  return async (req) => {
    const address = throttleAddress(req.ip);
    if (address === null) {
      // No address to count against: let the create through, say so once.
      if (!warnedNoAddress) log.warn(`${event}NoAddress`, { reason: 'no usable address; throttle fails open' });
      warnedNoAddress = true;
      return true;
    }
    const admitted = await counters.admit(key(address), limit, windowMs, randomUUID());
    if (!admitted || !loggedFirstAdmit) {
      log.info(`${event}Shape`, {
        entries: forwardedEntryCount(req.headers['x-forwarded-for']),
        address,
        verdict: admitted ? 'admitted' : 'refused',
      });
    }
    loggedFirstAdmit ||= admitted;
    return admitted;
  };
}

/** The queue join's own gate (amendment 14 b): the same mechanism under the
 *  join bucket. */
export function joinGate(deps: Omit<CreateGateDeps, 'key' | 'event'>): CreateGate {
  return createGate({ ...deps, key: COUNTER_KEYS.joinThrottle, event: 'door.joinThrottle' });
}
