import type { Metadata } from "next";

/**
 * Det sökmotorerna får veta om en öppen sida: titel, beskrivning och sidans
 * **kanoniska adress**. Sajten svarar även på hittalyan.vercel.app, och utan den
 * kan Google räkna de två som dubbletter och välja fel.
 *
 * Sätt aldrig `alternates` i rotlayouten: den ärvs, och då hade varje sida utan
 * egen adress sagt att den är startsidan.
 *
 * Nyckelord (`keywords`) saknas med flit. Google läser dem inte alls.
 */
export function publicMetadata({ title, description, path }: { title?: Metadata["title"]; description: string; path: string }): Metadata {
  return { ...(title ? { title } : {}), description, alternates: { canonical: path } };
}
