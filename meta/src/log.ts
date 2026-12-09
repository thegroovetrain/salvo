// Structured stdout logger, the same line format as the game server's
// (server/src/log.ts): `level event {json-fields}`, no timestamp (the platform
// stamps stdout). Its own copy because meta/ imports nothing from server/
// (Story 13.3, AC 5). No player name and no secret ever goes in a field.

export type LogFields = Record<string, unknown>;

type Level = 'info' | 'warn' | 'error';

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

export function logError(event: string, fields: LogFields = {}): void {
  console.log(formatLine('error', event, fields));
}
