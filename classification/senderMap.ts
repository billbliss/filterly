// classification/senderMap.ts
//
// A learned sender -> folder map: the filing layer's memory of where a
// sender's mail has consistently gone, consulted BEFORE per-message rules.
//
// Why this layer exists: header signals decay (List-Id fell from common to
// ~4% of mail as senders migrated ESPs and the 2024 bulk-sender rules made
// List-Unsubscribe-Post the standard bulk marker), but sender identity is
// stable. Real mailboxes are also extremely sender-concentrated — in the
// billbliss.net backlog census, 500 senders accounted for 81% of 130,777
// messages — so a map learned from confident filings resolves most mail
// instantly and leaves the rules (and any judgment layer) a shrinking
// residue of first-time and genuinely mixed senders.
//
// The map is keyed by full From address (lowercased) and stores folder
// NAMES, not labels: it belongs to the filing layer, beside folderMap.
// Senders whose mail legitimately splits across folders (marketplaces,
// travel platforms) never reach the consistency bar and fall through to
// per-message classification, which is the correct outcome.
//
// NOTE: the map DATA enumerates a mailbox's correspondents. Keep data files
// out of public repositories — only this module belongs in the repo.

export interface SenderMapEntry {
  /** Confident filings per destination folder. */
  filings: Record<string, number>;
  /** Total confident filings recorded for this sender. */
  total: number;
}

export type SenderMap = Record<string, SenderMapEntry>;

export interface SenderLookupOptions {
  /** Minimum total filings before the map may answer. Default 3. */
  minFilings?: number;
  /** The leading folder's share of filings must be at least this. Default 0.9. */
  minShare?: number;
}

const normalize = (from: string): string => from.trim().toLowerCase();

/**
 * The folder this sender's mail goes to, or undefined when the map has no
 * confident answer (too few filings, or filings split across folders).
 */
export function lookupSenderFolder(
  map: SenderMap,
  from: string,
  opts: SenderLookupOptions = {},
): string | undefined {
  const minFilings = opts.minFilings ?? 3;
  const minShare = opts.minShare ?? 0.9;
  const entry = map[normalize(from)];
  if (!entry || entry.total < minFilings) return undefined;
  let best: string | undefined;
  let bestCount = 0;
  for (const [folder, count] of Object.entries(entry.filings)) {
    if (count > bestCount) {
      best = folder;
      bestCount = count;
    }
  }
  if (best === undefined || bestCount / entry.total < minShare) return undefined;
  return best;
}

/**
 * Fold one confident filing into the map. Returns a NEW map; the input is
 * not mutated. Only confident outcomes should be recorded (rules above
 * threshold, map hits, or reviewed judgment) — recording guesses teaches
 * the map the guesses.
 */
export function recordFiling(
  map: SenderMap,
  from: string,
  folder: string,
): SenderMap {
  const key = normalize(from);
  const prev = map[key] ?? { filings: {}, total: 0 };
  return {
    ...map,
    [key]: {
      filings: { ...prev.filings, [folder]: (prev.filings[folder] ?? 0) + 1 },
      total: prev.total + 1,
    },
  };
}

/** Validate and normalize parsed JSON into a SenderMap. Throws on bad shape. */
export function parseSenderMap(json: unknown): SenderMap {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error("sender map must be a JSON object keyed by From address");
  }
  const out: SenderMap = {};
  for (const [from, raw] of Object.entries(json as Record<string, unknown>)) {
    const e = raw as Partial<SenderMapEntry>;
    if (typeof e !== "object" || e === null || typeof e.filings !== "object" || e.filings === null) {
      throw new Error(`sender map entry for ${from} is malformed`);
    }
    const filings: Record<string, number> = {};
    let total = 0;
    for (const [folder, count] of Object.entries(e.filings)) {
      if (typeof count !== "number" || count < 0) {
        throw new Error(`sender map count for ${from} -> ${folder} is not a number`);
      }
      filings[folder] = count;
      total += count;
    }
    out[normalize(from)] = { filings, total };
  }
  return out;
}
