/** Choices and defaults for Template Configuration → Automation. Shared by the form and the server. */

export const INCOMING_SOURCES = [
  { value: 'manual', label: 'Manual upload' },
  { value: 'sftp', label: 'SFTP folder' },
  { value: 'email', label: 'Email inbox' },
  { value: 'cloud', label: 'Cloud storage (S3, Azure Blob, Google Drive)' },
] as const;

export const FREQUENCIES = [
  { value: '15m', label: '15 minutes' },
  { value: '1h', label: '1 hour' },
  { value: '4h', label: '4 hours' },
  { value: 'daily', label: 'Daily at 6:00' },
] as const;

export const OUTGOING_TRIGGERS = [
  { value: 'closeout', label: 'After close-out' },
  { value: 'release', label: 'After release' },
] as const;

export const OUTGOING_DESTINATIONS = [
  { value: 'download', label: 'Download only' },
  { value: 'sftp', label: 'SFTP folder' },
  { value: 'email', label: 'Email' },
  { value: 'cloud', label: 'Cloud storage (S3, Azure Blob, Google Drive)' },
] as const;

type V<T extends readonly { value: string }[]> = T[number]['value'];

export interface AutomationSettings {
  incoming: { source: V<typeof INCOMING_SOURCES>; location: string; pattern: string; frequency: V<typeof FREQUENCIES>; archive: boolean };
  outgoing: {
    trigger: V<typeof OUTGOING_TRIGGERS>;
    destination: V<typeof OUTGOING_DESTINATIONS>;
    location: string;
    filename: string;
    notify: string;
    includeExceptions: boolean;
  };
}

export const AUTOMATION_DEFAULT: AutomationSettings = {
  incoming: { source: 'manual', location: '', pattern: '', frequency: '1h', archive: false },
  outgoing: { trigger: 'closeout', destination: 'download', location: '', filename: '', notify: '', includeExceptions: false },
};

export const labelOf = (list: readonly { value: string; label: string }[], v: string) => list.find((x) => x.value === v)?.label ?? v;
