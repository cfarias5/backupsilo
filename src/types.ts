export type VaultEntry = {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  folder: string;
  tags: string[];
  favorite: boolean;
  totp?: string;
  /** Icono propio (data-URL PNG 96×96) por si la URL no tiene favicon. */
  icon?: string;
  createdAt: string;
  updatedAt: string;
};

export type VaultEntryRow = {
  id: string;
  payload: string; // encrypted JSON of VaultEntry
  created_at: string;
  updated_at: string;
};

export type VaultMeta = {
  id: number;
  kdf_salt: string;
  kdf_params: string; // JSON
  enc_key_check: string;
  version: number;
  created_at: string;
};

export type KdfParams = {
  memorySize: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
  algo: 'argon2id';
  version: number;
};

export type UnlockedVault = {
  encKey: Uint8Array;
  metaSalt: Uint8Array;
  params: KdfParams;
};

export type ImportSource = 'csv' | 'json' | 'bitwarden_csv' | 'bitwarden_json' | 'keepass_csv' | 'xlsx' | 'generic';

export type ImportResult = {
  imported: number;
  skipped: number;
  errors: string[];
};
