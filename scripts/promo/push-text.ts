/**
 * Notisens text för scen 8 i reklamfilmen, räknad med samma funktion som en
 * riktig bevakningsnotis (`pushPayload()` i notify.ts), så att filmen visar
 * exakt det en användare får. Skriver JSON: { title, body, path }.
 *
 *   npx tsx scripts/promo/push-text.ts <annons-id>
 */
import "dotenv/config";
import { prisma } from "../../src/lib/prisma";
import { pushPayload } from "../../src/lib/notify";

async function main() {
  const id = process.argv[2];
  if (!id) throw new Error("Ange annonsens id, t.ex. stockholm:123456");
  const listing = await prisma.listing.findUniqueOrThrow({ where: { id } });
  const p = JSON.parse(pushPayload({ market: listing.market, name: "", tag: "promo" }, [listing], "sv"));
  console.log(JSON.stringify({ title: p.title, body: p.body, path: new URL(p.url).pathname }));
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
