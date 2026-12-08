/**
 * The contacts the owner picked, with their raw numbers, kept on this device only so the invite
 * list survives a reload. Selected numbers are transmitted over HTTPS for server matching; persisted server records use keyed hashes rather than these numbers (see
 * docs/architecture/phonebook-identity-resolution.md). Scoped per Grogoni user and cleared on
 * logout. Storage can be missing or throw (private window, blocked site data): every access
 * degrades to "nothing cached".
 */
export const devicePhonebookStoragePrefix = "grogoni.phonebook.v1:";
const storagePrefix = devicePhonebookStoragePrefix;

export interface DevicePhonebookContact {
  name: string;
  phone: string | null;
  phones?: Array<{ e164: string; label: string }>;
  email: string | null;
  /** The server phonebook node this contact landed on at its last sync. */
  nodeId: string | null;
}

export function writeDevicePhonebook(userId: string, contacts: DevicePhonebookContact[]): void {
  try {
    localStorage.setItem(storagePrefix + userId, JSON.stringify(contacts));
  } catch {
    // Quota or blocked storage: the list still works for this session.
  }
}

export function clearDevicePhonebooks(): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(storagePrefix)) localStorage.removeItem(key);
    }
  } catch {
    // Nothing stored, nothing to clear.
  }
}
