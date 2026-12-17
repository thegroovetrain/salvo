# Forged: game servers on Vultr

Forged 2026-12-13. Outcome: HARDENED. Full record: `.memlog.md` here. Feeds a correct-course / story for the move, the drain-before-deploy story (`deferred-work.md`), `bmad-spec`.

## Decided (Eric)

- **The move.** Game servers go to Vultr before launch. Portal, Meta API and the key/value store stay on Render.
- **Size.** One 4-CPU machine running 3 workers (or more) as headroom, not from a measurement. Each worker is its own named game server with its own public address.
- **Drain.** Not automatic on any host; we build it. Accepted.
- **Store.** Stays on Render. Its allow list opens to the Vultr machines; game servers use the external encrypted address and password; the password is set on the machine, never in a repo file. The Meta API keeps the private link.
- **Dev.** Moves too: its own small Vultr machine, the same pipeline from `development`, so every release rehearses on dev first.
- **Attack protection.** Vultr's DDoS add-on on for production from day one, off for dev.

## Offered, not objected to

- **Updates by overlap.** New workers start beside the old on the same machine; old ones close, run their matches out and exit; the Meta API seats on the new ones at once. This removes the protocol-version wait across two clouds.
- **Pipeline shape.** GitHub Actions builds the image, stores it in a registry, logs into the machine over SSH and swaps workers. A small web server on the machine gets the certificate. The pipeline holds an SSH key, never the Vultr API key (a Vultr key cannot be limited and controls the whole account).

## Rejected

- Vultr's managed Valkey: it moves the internet hop to the Meta API, the busier side, and adds a bill.
- Running Valkey ourselves on the Vultr machine: more to operate, same hop.
- The Vultr MCP for deploys: it is read-only by design. Useful for looking, not for CI/CD.
- Watchtower (archived). Kamal, Dokku and Coolify assume 30–60 second drains.

## Still open

- Shared or dedicated CPUs: decide from the capacity run on real hardware, which has never been done (`HC_CAPACITY` is still the placeholder 8).
- Region: Seattle or Silicon Valley, near the Oregon store. Delay not measured.
- The coupon's exact terms (Vultr's site blocked the read).
- Whether Render bills the store's outside traffic as bandwidth.
- `docs/deploy.md:179` says running matches finish on SIGTERM; the code ends them at once.
