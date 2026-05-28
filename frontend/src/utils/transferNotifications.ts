const STORAGE_PREFIX = 'twakas_seen_transfers';

function storageKey(branchId: string, userId: string): string {
  return `${STORAGE_PREFIX}_${branchId}_${userId}`;
}

export function getSeenTransferIds(branchId: string, userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey(branchId, userId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function markTransfersSeen(branchId: string, userId: string, transferIds: string[]): void {
  if (!transferIds.length) return;
  const seen = getSeenTransferIds(branchId, userId);
  transferIds.forEach(id => seen.add(id));
  const trimmed = [...seen].slice(-500);
  try {
    localStorage.setItem(storageKey(branchId, userId), JSON.stringify(trimmed));
  } catch {
    /* ignore quota */
  }
}

export function countUnread(transferIds: string[], seen: Set<string>): number {
  return transferIds.filter(id => !seen.has(id)).length;
}
