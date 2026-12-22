// Structured stdout logger, the same line format as the game server's and the
// Meta API's: `level event {json-fields}`, no timestamp (the platform stamps
// stdout). Its own copy because maps/ imports nothing from server/ or meta/. No
// secret ever goes in a field, and the seed of a stocked map is one until a
// match uses it (maker.ts).

export type LogFields = Record<string, unknown>;

type Level = 'info' | 'warn';

function formatLine(level: Level, event: string, fields: LogFields): string {
  let json: string;
  try {
    json = JSON.stringify(fields);
  } catch {
    json = '{"logError":"unserializable-fields"}';
  }
  return `${level} ${event} ${json}`;
}

export function logInfo(event: string, fields: LogFields = {}): void {
  console.log(formatLine('info', event, fields));
}

export function logWarn(event: string, fields: LogFields = {}): void {
  console.log(formatLine('warn', event, fields));
}
