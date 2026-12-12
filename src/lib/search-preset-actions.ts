"use server";

import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { MARKETS, type Market } from "@/lib/markets";
import { normalizeSearch } from "@/lib/saved-search";

/**
 * Sparade sökningar på /lagenheter. Öppet för alla inloggade, inte bara Pro: det är
 * en genväg till filter som redan finns för alla, medan notiserna är det som säljer
 * Pro. Ändras det, kontrollera Pro här och inte bara i gränssnittet.
 */

/** Tak per kö, så att listan i panelen förblir en lista man överblickar. */
const MAX_PRESETS = 20;
const MAX_NAME = 60;

export interface SearchPresetDTO {
  id: string;
  name: string;
  query: string;
}

export type PresetResult = { ok: true; preset: SearchPresetDTO } | { ok: false; error: "name" | "empty" | "limit" };

export async function createSearchPreset(market: Market, name: string, query: string): Promise<PresetResult> {
  const session = await requireSession();
  if (!MARKETS.includes(market)) return { ok: false, error: "empty" };
  const trimmed = name.trim().slice(0, MAX_NAME);
  if (!trimmed) return { ok: false, error: "name" };
  // Bara sökparametrar sparas, i fast ordning; allt annat i adressen kastas.
  const normalized = normalizeSearch(query);
  if (!normalized) return { ok: false, error: "empty" };

  const count = await prisma.searchPreset.count({ where: { userId: session.user.id, market } });
  if (count >= MAX_PRESETS) return { ok: false, error: "limit" };

  const preset = await prisma.searchPreset.create({
    data: { userId: session.user.id, market, name: trimmed, query: normalized },
    select: { id: true, name: true, query: true },
  });
  return { ok: true, preset };
}

export async function deleteSearchPreset(id: string): Promise<void> {
  const session = await requireSession();
  // deleteMany med användaren i villkoret: ingen kan ta bort någon annans.
  await prisma.searchPreset.deleteMany({ where: { id, userId: session.user.id } });
}
