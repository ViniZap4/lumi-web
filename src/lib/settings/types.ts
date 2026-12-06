// Shapes of the settings registry and store (SPEC-SETTINGS §3, §5.2).

export type SettingScope = 'device' | 'account' | 'book';
export type SettingType = 'bool' | 'int' | 'float' | 'enum' | 'string' | 'list' | 'action';
export type SettingValue = boolean | number | string | SettingValue[];

export interface SettingRow {
  id: string;
  type: SettingType;
  default: SettingValue | null;
  /** enum: allowed values; int/float: {min,max,step}. */
  values: SettingValue[] | { min?: number; max?: number; step?: number } | null;
  scopes: SettingScope[];
  platforms: string[];
  /** Web legacy key: `<storage key>` or `<storage key>#<field>`. */
  web?: string;
  /** Web legacy value spellings -> registry values. */
  webMap?: Record<string, SettingValue>;
}

export interface SettingsRegistry {
  registry: number;
  version: number;
  rows: SettingRow[];
}

/** The content of `lumi.v2.settings` (and of settings.yaml on the Mac). */
export interface SettingsFile {
  registry: number;
  settings: Record<string, unknown>;
  unknown: Record<string, unknown>;
  legacy: Record<string, unknown>;
}

export interface MigrateDiag {
  id: string;
  winner: 'legacy' | 'settings';
}

export interface Resolved {
  value: unknown;
  source: SettingScope | 'default';
  overridden: { source: SettingScope; value: unknown } | null;
}
