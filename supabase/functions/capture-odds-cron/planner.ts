export type FaseCaptura = "cierre" | "primera" | "refresco";

export interface Candidate {
  id: number;
  kickoff: string;
  home: string;
  away: string;
}

export interface LogInfo {
  lastAt: string;
  unmatchedStreak: number;
}

export interface Planned extends Candidate {
  fase: FaseCaptura;
  priority: number;
}

const MAX_SELECTED = 1;
const CLOSURE_WINDOW_MS = 6 * 3600_000;
const REFRESH_COOLDOWN_MS = 24 * 3600_000;
const MAX_UNMATCHED_STREAK = 4;

export function planCaptures(
  candidates: Candidate[],
  logs: Map<number, LogInfo>,
  nowMs: number,
): { selected: Planned[]; omitidos: number } {
  const scored: Planned[] = [];
  let omitidos = 0;

  for (const c of candidates) {
    const kickoffMs = Date.parse(c.kickoff);
    if (!Number.isFinite(kickoffMs) || kickoffMs <= nowMs) {
      omitidos++;
      continue;
    }

    const log = logs.get(c.id);
    if (log && log.unmatchedStreak >= MAX_UNMATCHED_STREAK) {
      omitidos++;
      continue;
    }

    const hoursToKickoff = (kickoffMs - nowMs) / 3600_000;
    const lastMs = log ? Date.parse(log.lastAt) : NaN;
    const elapsedSinceLast = Number.isFinite(lastMs) ? nowMs - lastMs : Infinity;

    if (kickoffMs - nowMs <= CLOSURE_WINDOW_MS) {
      if (elapsedSinceLast >= 45 * 60_000) {
        scored.push({ ...c, fase: "cierre", priority: hoursToKickoff });
      } else {
        omitidos++;
      }
      continue;
    }

    if (!log) {
      scored.push({ ...c, fase: "primera", priority: 100 + hoursToKickoff });
      continue;
    }

    if (elapsedSinceLast >= REFRESH_COOLDOWN_MS) {
      scored.push({ ...c, fase: "refresco", priority: 1000 + hoursToKickoff });
    } else {
      omitidos++;
    }
  }

  scored.sort((a, b) => a.priority - b.priority);
  const selected = scored.slice(0, MAX_SELECTED);
  omitidos += Math.max(0, scored.length - selected.length);

  return { selected, omitidos };
}
