@AGENTS.md

# Hitta Lyan

Bevakar nya hyresrätter hos fyra bostadsförmedlingar och en rikstäckande marknadsplats,
och hör av sig via mail och push-notis så fort en annons matchar användarens filter. Drivs på hittalyan.se (Vercel).

Kommentarer och dokumentation i det här projektet skrivs på **svenska**, i klarspråk.
Användargränssnittet finns på svenska och engelska.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · Tailwind 4 · Framer Motion ·
Prisma 7 + PostgreSQL (Neon i produktion) · Better Auth · next-intl · Resend ·
Web Push (VAPID) · MapLibre GL + OpenFreeMap · Stripe.

## Kommandon

| Kommando | Gör |
| --- | --- |
| `npm run dev` | Utvecklingsserver på :3000 |
| `npm run poll` | Kör en hämtning + notiser manuellt |
| `npm run db:studio` | Prisma Studio |
| `npx prisma migrate dev --name x` | Ny migrering lokalt |
| `node scripts/generate-icons.mjs` | Ritar om favicon och app-ikoner |

Lokal databas körs i Docker: `docker start hittalyan-postgres` (port **5433**, användare,
lösenord och databas heter alla `hittalyan`).

Kör alltid `npx tsc --noEmit -p .` och `npx eslint src` innan commit. `npx next build`
fångar dessutom fel som bara syns vid produktionsbygge.

## Marknaderna

Fem källor, definierade i `src/lib/markets.ts`: fyra bostadsförmedlingar med kö och
kötid, plus HomeQ, som är något annat – en marknadsplats där drygt tvåtusen privata
hyresvärdar annonserar, var och en med sin egen kö. Där finns varken gemensam kötid,
kötidsstatistik eller sista dag att söka, och den skillnaden ska synas i gränssnittet
i stället för att jämnas ut.

En användare **tillhör en kö i taget**: valet görs vid registrering och byts under
Konto. Utloggade styr valet med en cookie (`hl_market`) och får Stockholm om de inte
valt något. `getCurrentMarket()` i `src/lib/market-context.ts` avgör vad som visas, och
läser användarens val ur databasen och inte ur sessionen, eftersom Better Auth cachar
sessionen i fem minuter.

| Kod | Källa | Hämtas som | Chansmätare | Våning | Utrustning | Sista dag | Område |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `stockholm` | Bostadsförmedlingen i Stockholm | JSON | kvartiler | ja | ja | ja | region |
| `vast` | Boplats Väst | HTML + JSON | områdessnitt | ja | ja | ja | region |
| `syd` | Boplats Syd | GraphQL | antal sökande | nej | ja | ja | region |
| `uppsala` | Uppsala bostadsförmedling | GraphQL | antal sökande | nej | ja | ja | region |
| `homeq` | HomeQ | JSON | ingen | nej | nej | nej | hela landet |

Skillnaderna är inte kosmetiska: sorteringar, filterfält och chansmätare tas bort där
källan saknar underlag (`sortOptionsFor()`, `MarketInfo.hasFloor`, `hasAmenities`,
`hasSpecialQueues`, `hasDeadline`). Lägg inte tillbaka dem "för symmetrins skull" – en
tom chansmätare eller en kryssruta som alltid ger noll träffar är sämre än ingen alls.

`MarketInfo.coverage` skiljer `region` från `national`. Bara HomeQ är rikstäckande, och
det syns på flera ställen: mosaiken på startsidan tänder hela landet i stället för ett
område, och kartan på `/lagenheter` ramar in halva Sverige i stället för en stad.

`Listing.id` är `"<marknad>:<id hos källan>"`, eftersom förmedlingarna har var sin
id-serie i olika format (heltal, stora heltal, hexadecimala strängar).

## Datakällorna

Ingen av förmedlingarna har ett publikt API. Vi använder samma endpoints som deras egna
webbplatser anropar. De är odokumenterade och kan ändras utan förvarning. En adapter per
källa ligger i `src/lib/sources/`, bakom ett gemensamt `Source`-gränssnitt.

Listhämtningen försöks om vid tillfälliga fel (`withRetry()` i `sources/types.ts`): 5xx,
429, 408 och nätverksfel går över av sig själva, ett 404 gör det inte. Extraanropen per
annons försöks **inte** om – de är valfria, delar på tidsbudgeten och tas nästa körning.

**Stockholm** (`sources/stockholm.ts`)

- **`https://bostad.stockholm.se/AllaAnnonser/`** – alla aktuella annonser som JSON
  (~700 st, ~900 kB). Den gamla adressen `/Lista/AllaAnnonser` ger 404.
  Kräver `User-Agent` och `X-Requested-With: XMLHttpRequest`.
- **`https://bostad.stockholm.se/SokOmraden?s=<prefix>`** – register över kommuner och
  stadsdelar. Prefixsökning, max 20 träffar per anrop. `scripts/fetch-omraden.mjs`
  räknar upp hela registret rekursivt till `src/data/omraden.json` (~840 stadsdelar).
  Behöver bara köras om när registret ändrats. Övriga förmedlingar publicerar inget
  register, så deras områden byggs av namnen i annonserna.

Varje annons bär `LiknadeLagenhetStatistik.KotidFordelningQ1/Q3`, alltså kvartilerna för
kötiden hos dem som fått liknande lägenheter.

**Boplats Syd och Uppsala** (`sources/momentum.ts`) kör samma plattform (Momentum).

- **`POST <bas>/mypages/api`** med frågan `getRentalObjectsAvailable`. Ett anrop ger allt:
  rum, yta, hyra, balkong, hiss, koordinater, region, stadsdel, hyresvärd, sista dag och
  antal sökande. Ingen inloggning behövs.
- **Frågan måste vara namngiven.** En anonym operation avvisas med
  "Introspection queries are not allowed". `Origin` och `Referer` ska sättas.
- Plattformen lämnar **inte** ut våningsplan i listan (bara i objektfrågan, som kräver ett
  anrop per annons) och har **ingen kötidsstatistik**. Statistiken på deras webbplatser
  ligger i inbäddade Power BI-rapporter och går inte att hämta.
- **Direktlänk till objektet: `<bas>/mypages/app/visa/<rentalObjectId>`.** Den öppnar
  lägenheten med intresseanmälan, utan inloggning. Vi trodde länge att det inte fanns
  någon delbar adress och länkade till söklistan, och testarna hittade inte fram.
- Förmedlingen lägger ofta ut **flera likadana objekt** – olika id, samma adress, storlek
  och hyra (Rackarbergsgatan 14 i Uppsala hade elva studentrum). Listan slår ihop dem
  till ett kort med "N likadana lägenheter" (`groupIdentical()` i `src/lib/identical.ts`).

**Boplats Väst** (`sources/boplats-vast.ts`) har inget JSON-flöde.

- **`https://boplats.se/sok?types=1hand`** – serverrenderad HTML med alla annonser på en
  sida, ingen sidbläddring (~110 st). Ger bara id och grunduppgifter.
- **`https://boplats.se/objekt/1hand/<id>`** – objektsidan, som har våning, balkong, hiss,
  koordinater, hyresvärd, antal sökande och sista dag. Sista dagen saknar årtal
  ("10 september"), så året gissas till det närmaste framåt i tiden.
- **`https://boplats.se/area_statistics/1hand/<id>`** – JSON med `averageQueueDays`,
  alltså genomsnittlig kötid i området senaste 12 månaderna. Grunden för chansmätaren
  här. Ändras långsamt och hämtas därför bara en gång per annons.
- Objektsidan hämtas bara för **nya** annonser (högst 30 per körning) plus ett fåtal äldre
  (12 per körning, äldst först) så att antalet sökande inte blir inaktuellt. Rör inte
  taken utan att tänka på att det är en vanlig webbplats, inte ett API.

**HomeQ** (`sources/homeq.ts`) är den enda källan med ett riktigt API.

- **`POST https://api.homeq.se/api/v3/search`** med `{"amount": 10000}` – hela utbudet i
  **ett** anrop: adress, kommun, ort, koordinat, hyra, rum, yta, bilder, tillträde och
  målgrupp. ~8 MB på ~3 sekunder, drygt sextusen annonser. **10 000 är HomeQ:s tak**
  (10 001 ger tomt svar) och `offset` ignoreras, så det finns ingen sidbläddring.
- **En tom kropp ger bara tio träffar.** HomeQ ändrade det i september 2026 utan
  förvarning. Tio är inte noll, så det gick förbi spärren mot tomma svar, och varje
  körning avaktiverade allt utom tio annonser. Källan kastar därför nu ett fel när
  `results` är färre än `total_hits` – ett stympat svar får aldrig nå pollningen.
- Bilderna skickas bara vidare för annonser som saknar sparade bilder (`images:
  undefined` annars). Att jämföra drygt sextusen bildlistor varje halvtimme var den
  största posten i Neons datatrafik, och adresserna ändras inte för en annons.
- **`GET /api/v1/landlords/list`** – hyresvärdarnas namn, som annonserna bara refererar
  till med ett id.
- **Objektfrågan `/api/v1/object/<id>` används med flit inte.** Den skulle ge våning,
  balkong, hiss och nyproduktion, men bara med ett anrop per annons, och HomeQ
  rate-limitar den: några hundra i rad svarade 429 på var och en. Därför står
  `hasFloor` och `hasAmenities` på false för HomeQ.
- Projektannonser (`type: "project"`) sorteras bort: de beskriver ett nybygge och inte en
  bestämd lägenhet, och saknar både hyra, rum och yta.
- Eftersom ett anrop ger allt tar källan **ingen** del av tidsbudgeten för extraanrop
  (`usesFetchBudget` är inte satt) – den lämnas till Stockholm och Väst.

**Var sparsam med anropen.** Var 30:e minut är avsiktligt valt, dels för Neons
CU-timmar, dels av hänsyn till servrar som inte är byggda för att vara öppna API:er.

## Struktur

```
src/app/
  page.tsx              Startsida (marknadsföring)
  (app)/                Inloggat läge, delad meny
    lagenheter/         Listan (öppen även utloggad, se nedan)
    lagenheter/[id]/    En enskild annons, dit mail och push leder
    bevakningar/        Sparade filter, kräver Pro
    konto/ pro/ admin/
    kontakt/            Kontaktformulär, kräver inloggning
    hyresratter/[stad]/ Stadssidor för sökmotorer
    om-oss/ ansvarsfriskrivning/
  (auth)/               login, register, glomt-losenord
  api/                  auth, cron/poll, push, stripe
src/lib/                Affärslogik, se nedan
src/i18n/ src/messages/ Språkstöd
```

`src/lib` i korthet: `markets.ts` beskriver förmedlingarna, `sources/` hämtar från dem,
`consent.ts` håller cookie-samtycket,
`poll.ts` sparar och notifierar, `market-context.ts` avgör vilken kö som visas,
`matching.ts` avgör om en annons matchar en bevakning, `filters.ts` översätter
sökparametrar till Prisma-frågor, `chance.ts` bedömer chansen, `plan.ts` avgör Pro,
`notify.ts` skickar mail och push, `format.ts` formaterar per språk.

**Adresserna ligger direkt under roten.** Tidigare låg allt under `/app`, vilket såg
tråkigt ut. `next.config.ts` har permanenta omdirigeringar från de gamla adresserna,
behåll dem: hemskärmsinstallationer och bokmärken pekar dit.

## Sidbyten

Alla sidor är dynamiska: de läser session, vald kö och databas, så varje sidbyte kostar
ett anrop till servern. Utan `loading.tsx` står webbläsaren kvar på den gamla sidan under
tiden – det ser ut som att ingenting händer – och Next hoppar dessutom över förhämtningen
av dynamiska sidor helt, eftersom det inte finns något att förhämta.

- `src/app/(app)/loading.tsx` är skelettet för alla inloggade sidor, och
  `lagenheter/loading.tsx` det egna för annonslistan. Byggstenarna finns i
  `components/skeleton.tsx`. **Lägg till ett skelett när du lägger till en tung sida.**
- **Utloggade besök ska aldrig väcka databasen** (`src/lib/public-cache.ts`). Neon somnar
  först efter fem minuter utan frågor och räknar all vaken tid, så ett enda besök kostar
  fem minuter av gratisnivåns 100 CU-timmar i månaden (drygt 13 vakna timmar per dygn, varav
  hämtningen tar fyra). Därför:
  - Varje förmedling har **ett** sparat svar med alla aktiva annonser, packat med gzip.
    Listan, annonssidorna och sajtkartan läser ur det. Spara inte per annons eller per
    sida: så var det ett dygn i december 2026, och en robot som gick igenom sajtkartan höll
    databasen vaken ändå.
  - Svaren, startsidans siffror, stadssidorna och `/instagram` har taggen `PUBLIC_TAG`.
    Sista steget i `poll.yml` tömmer den och fyller på nytt (`/api/cron/cache`,
    `src/lib/cache-refresh.ts`), medan databasen ändå är vaken. Högst en gång i timmen, för
    Neons datatrafik. Nya öppna sidor ska göra likadant och läggas till i
    `warmPublicCache()`.
  - Använd `sharedCache()` (`src/lib/shared-cache.ts`), inte `unstable_cache` direkt: Next
    gör nyckeln av funktionens kod, som skiljer sig mellan sidornas paket, och då hittar
    sidorna inte det som fyllts på. Byt version i namnet när svaret får nytt innehåll.
    Prova med ett produktionsbygge och databasen avstängd.
  - HomeQ är för stort för ett samlat svar och sparas sida för sida i en timme. Dit når bara
    den som själv valt kön.
  - **Inloggade läser alltid färskt.** Fördröjningen för utloggade räknas när sidan visas,
    ur `firstSeenAt`, inte när svaret sparas.
  - Anropa inte `revalidatePath("/lagenheter")` i onödan: det tömmer även de här svaren.
- **Annonskorten har `prefetch={false}`.** Next förhämtar varje länk som syns, och för en
  sida med `loading.tsx` är det ett riktigt serveranrop. En visning av listan gav 64
  anrop bara för korten, och Vercels gratisnivå har fyra timmars CPU-tid per 30 dagar. Menyn
  förhämtas fortfarande.
- Frågor som inte beror på varandra ska ligga i samma `Promise.all`. Databasen ligger
  inte i samma rum som funktionen i produktion, så varje extra led i kedjan syns.
- `getCurrentUser()` i `market-context.ts` är `cache()`ad och hämtar användarraden en
  gång per anrop. Använd den i stället för en egen `prisma.user.findUnique`, annars
  hämtas samma rad två gånger (kön är ju redan läst ur den).
- Neons gratisnivå sover efter inaktivitet. Första sidbytet efter en paus tar några
  sekunder oavsett vad vi gör – skelettet gör åtminstone att det syns att något händer.
- **Laddningshuset** (`components/building-loader.tsx`) är logotypens hus som ritas
  upp och får fönstren tända ett i taget. Det finns **ett** för hela sajten,
  `GlobalPageLoader` i rotlayouten, och det visas så länge något har sagt till via
  `src/lib/page-loading.ts`. Rita aldrig ett eget kort – säg till i stället:
  - **Sidbyten:** klick på interna länkar räknas automatiskt (lyssnare på `document`),
    även till sidor utan `loading.tsx`, som startsidan och inloggningen. Klicket släpps
    när adressen bytts, och då har `PageLoadingMarker` i målsidans `loading.tsx`
    redan tagit över – huset står kvar tills sidan är klar, utan att blinka.
  - **Något annat som tar tid:** `usePageLoading(pending, text)`. Används för sökning
    och sortering på `/lagenheter`, byte av förmedling och språk, hämtningen i
    adminportalen, sparande av bevakning samt inloggning och registrering.
  - Små åtgärder med egen återkoppling på knappen (favorit, spara namn) ska **inte**
    lägga ett kort över hela sidan.
  - Sök-knappen har en liten variant, och filtret fälls ihop först när de nya
    träffarna är framme, så att den hinner synas.
  - Kortet tonas in efter 0,15 s, så snabba laddningar inte blinkar. Fönsterljuset har
    en egen färg, `--glow`. Animationen ligger i `globals.css` (`bl-*`) och står still
    med tända fönster vid `prefers-reduced-motion`.

## Behörighet och läge

| Läge | Ser |
| --- | --- |
| Utloggad | `/lagenheter` med karta och sidbläddring, men **24 h fördröjning** (`PUBLIC_DELAY_HOURS`) och en låst teaser som räknar de dolda. Inget filter, ingen sortering, ingen chansmätare. Parametrar i adressen ignoreras på servern. Förmedling går att byta, valet ligger i en cookie. |
| Inloggad (gratis) | Allt ovan utan fördröjning, plus filter, sortering, områdesantal och chansmätare. |
| Pro | Bevakningar med mail och push, och favoritmarkering av annonser. En bevakning hör till den kö den skapades i och **fortsätter notifiera även efter ett kösbyte**, eftersom man kan stå i flera köer. Nya konton får `TRIAL_DAYS` (14) dagar Pro. |
| Admin | Adminportal: användare, planer, avstängning, körningslogg. |

Att strypa det utloggade läget är ett medvetet val. Lätta inte på det utan att fråga.

**Menyn är densamma överallt**, även på startsidan: `AppNav` för inloggade och
`PublicNav` för utloggade (`components/nav.tsx`). Utloggade ser bara länkar som går
att öppna utan konto – Lägenheter och Om oss. Pro, Konto, Bevakningar och Kontakt
skickar en utloggad till inloggningen och hade bara varit en omväg dit.

### Betalning (Stripe)

Pro säljs som månad, år eller 3-månaderspass (`src/lib/stripe.ts`). Webhooken är det
enda som ger eller tar Pro; tacket efter köp (`purchase-dialog.tsx`) läser köpet ur
Stripe men ändrar ingenting.

**Ingen ska betala två gånger för samma tid.** Spärrarna ligger i lager, ta inte bort
någon av dem för att en annan "redan täcker":

- Knapparna på `/pro` erbjuder bara köp som går ihop (`planButton()`): inget pass medan
  en prenumeration förnyas, och en uppsagd prenumeration *återupptas* i stället för
  att en ny tecknas.
- Checkout-routen frågar **Stripe**, inte databasen, om kunden redan har en
  prenumeration (`liveSubscriptions()`). Databasen ligger efter tills webhooken kommit.
- En ny kassa stänger kundens äldre öppna kassor (två flikar, dubbelklick).
- Uppstår ändå en andra prenumeration avslutar webhooken den yngre, betalar tillbaka
  och larmar (`stopDuplicate()`).
- Har användaren redan Pro till ett datum (provperiod, pass, admin) börjar en ny
  prenumeration dra pengar först då, via `trial_end` (`subscriptionStartsAt()`). Stripe
  kallar det provperiod; `/pro` förklarar det under knappen.
- En prenumeration som avbryts **omedelbart** i Stripe tar Pro med sig direkt
  (`endOfDeleted()`), men bara den tid prenumerationen själv gett. Avbryts den före
  första dragningen får användaren tillbaka exakt den Pro-tid hen hade innan
  (`proUntil` i prenumerationens metadata) – inte de två dygn Stripe kräver som
  minsta startsträcka, annars går det att få gratisdygn genom att teckna och säga upp.
  Uppsagd till periodens slut sparas som `canceling` och visas som uppsagd, inte som
  "förnyas automatiskt". En som väntar på första dragningen (`trialing`) visas som
  "börjar {datum}".
- Pro utan slutdatum (admin, eller tills vidare från en admin) har inget att köpa:
  knapparna är utslagna och checkout-routen nekar (`hasLastingPro()`).
- Ett konto som tas bort i adminportalen får sina prenumerationer avslutade först.

**Webhooken** (`applyStripeEvent()`) ska tåla att Stripe skickar om och i fel ordning:

- Händelsen bokförs före hanteringen men tas bort igen om hanteringen kastar, så att
  Stripes omförsök faktiskt körs. Förut avfärdades det som "redan hanterad".
- Prenumerationen läses **på nytt** ur Stripe i stället för ur händelsen. Vid ett
  omedelbart avbrott kommer `updated` och `deleted` nästan samtidigt; kom `updated`
  sist återställdes Pro till periodens slut.
- En sen händelse om en gammal, avslutad prenumeration rör inte den som gäller nu.

`src/proxy.ts` gör en optimistisk cookie-koll för att slippa rendera skyddade sidor i
onödan. Den är **inte** säkerheten. Riktig kontroll sker i server components via
`requireSession()`, och Pro-kontroll via `requirePro()` i server actions.

## Better Auth

- **`Account.issuer` måste finnas i schemat.** Better Auth 1.7 skriver kolumnen, men
  deras egen schema-generator utelämnar den. Utan den kraschar registreringen.
- Roller sätts i `databaseHooks.user.create.before`: adresser i `ADMIN_EMAILS` blir admin.
  Samma hook sätter språk, kö och provperiod. **Allt hooken sätter måste stå i
  `user.additionalFields`**, annars kastar Better Auth det tyst. `market` och `locale`
  står där med `input: true`; `plan`, `planSource` och `planExpiresAt` med
  `input: false`, så att ingen kan ge sig själv Pro. Provperioden saknade dem fram
  till december 2026, och inget konto fick den dessförinnan.
- **Glömt lösenord och byte av e-post använder `emailOTP`-pluginet**, sexsiffriga koder
  som lever i 10 minuter och lagras hashade. Vid e-postbyte går koden till den **nya**
  adressen (`verifyCurrentEmail: false`), eftersom bytet redan kräver en inloggad session
  och poängen är att bevisa att den nya adressen ägs.
- **Byte av lösenord** ligger under Profil på `/konto` (`password-change-form.tsx`,
  Better Auths `changePassword`). Det kräver nuvarande lösenord, och "logga ut på
  andra enheter" är förvalt. Glömt lösenord länkas inte därifrån: `/glomt-losenord`
  skickar inloggade vidare till listan (`proxy.ts`).
- `BETTER_AUTH_URL` måste vara exakt den adress webbläsaren faktiskt står på, alltså
  `https://www.hittalyan.se` med www. Apex omdirigerar (308) till www, och en avvikelse
  gör att Better Auths ursprungskontroll avvisar inloggningar med `INVALID_ORIGIN`.
- `trustedOrigins` i `auth.ts` godkänner **utöver** baseURL: `hittalyan.vercel.app`,
  `VERCEL_URL` (preview-deployer) och allt i `TRUSTED_ORIGINS`. Vercel-adressen finns med
  för att sajten ska gå att använda när domänen blockeras av företagsfilter, vilket
  Defender for Endpoint gör med nyregistrerade domäner. Ta inte bort den utan att veta
  att domänen är fri.

## Språk

next-intl med språket i en **cookie**, inte i adressen, så alla URL:er är oförändrade.

- Ordlistor: `src/messages/sv.json` och `en.json`. **Lägg alltid till nyckeln i båda.**
- Server components: `getTranslations()`. Klientkomponenter: `useTranslations()`.
- Utanför React (mail, push, cron) finns `translatorFor(locale)` i `src/i18n/messages.ts`.
- Språket sparas även på användaren (`User.locale`) så att **mail och push** går ut på
  rätt språk, inte bara gränssnittet.
- Datum, tal och enheter formateras per språk via `src/lib/format.ts`. Använd dem,
  hårdkoda aldrig `toLocaleDateString("sv-SE")`.

## Utseende: ljust och mörkt läge

Färgerna ligger i två lager i `globals.css`. Underst råa toner per läge (`:root` och
`[data-theme="dark"]`), överst semantiska namn som Tailwind gör klasser av via
**`@theme inline`**. Utan `inline` fryser Tailwind värdet vid bygget och omskrivningen
i körning får ingen effekt.

Komponenter använder de **semantiska** klasserna (`bg-surface`, `text-accent`,
`border-line`, `text-muted`, `bg-subtle`, `text-faint`, `text-danger`, `text-warn`),
aldrig råa Tailwind-färger. Då byter hela gränssnittet läge av att variablerna skrivs om.

**Allt klickbart ska ha `cursor: pointer`.** Länkar, knappar, växlar, flikar – ser det
ut att gå att klicka på ska pekaren säga det. Tailwind 4 slutade sätta det på `<button>`
och följer webbläsarens `cursor: default`, vilket gjorde att lägesväljaren och "logga ut"
kändes döda bredvid länkarna. Regeln står därför **en gång** i `globals.css`
(`button:not(:disabled)`, `summary`, `label[for]`, `select`, kryss- och radioknappar,
`[role="button"]`, `[role="tab"]`) i stället för som `cursor-pointer` på varje komponent.
Utslagna knappar undantas – de har `disabled:cursor-not-allowed`. Klickbara element som
varken är knapp eller länk (kartans mosaikområden, filterpanelens rad) behöver klassen
själva.

**Aldrig webbläsarens `alert()`, `confirm()` eller `prompt()`.** De ser ut som ett
systemfel och går inte att styla. Bekräftelser går genom `ConfirmDialog`, frågor
efter ett värde genom `PromptDialog`, båda byggda på `ModalDialog`. ESLint stoppar
dem (`no-alert`). Lägg aldrig en dialog inuti ett `<form>`: den har ett eget, och
webbläsaren slänger formulär i formulär – då kan bekräftelseknappen skicka det
yttre formuläret.

- `text-accent` finns för att `text-brand-700` och `bg-brand-600` drar åt olika håll:
  accenttext måste bli **ljus** i mörkt läge medan knappar förblir mörka. Samma ramp
  kan inte tjäna båda.
- Valet ligger i **localStorage**, inte i en cookie: det behövs bara i webbläsaren.
  Priset är att servern inte känner det, så `THEME_INIT_SCRIPT` i `<head>` sätter
  `data-theme` före första målningen. Utan det blinkar sidan ljus.
- Växlaren läser med `useSyncExternalStore`, samma mönster som cookie-samtycket, vilket
  ger synk mellan flikar.
- **Kartan byter stil med temat** (OpenFreeMap `positron` / `dark`). En vit karta i ett
  mörkt gränssnitt lyser som en ficklampa. Stilen läses ur DOM vid initiering, inte via
  props, eftersom ett tema-beroende hade byggt om hela kartan vid varje byte.
- Markörnålarna behåller sina färger i båda lägena: de ska sticka ut mot kartan, inte
  smälta in. Popupens pillerfärger har däremot egna mörka toner.
- **Intoningar körs bara för det som monteras efter hydreringen** (`useAnimateEntrance()`
  i `src/lib/use-entrance.ts`). Framer Motion skriver startvärdet i serverns HTML, så en
  intoning från `opacity: 0` gör innehållet osynligt tills JavaScript laddat: 60 osynliga
  element på /lagenheter och ett Speed Index på nästan åtta sekunder. Starta aldrig en
  intoning på serverritat innehåll från `opacity: 0`.
- **Mailen är kvar i ljust läge.** E-postklienter stödjer inte teman pålitligt, och
  mallarna i `notify.ts` ska inte röras.

## Julsnön

Startsidan, stadssidorna och Om oss har fallande snö **1 december–6 januari** svensk tid
(`<Snowfall />`, säsongen i `src/lib/snow.ts`). Resten av året skickas inget till
webbläsaren. Den är ren CSS och animerar bara `transform`; Motion hade kört JavaScript
varje bildruta. Den ligger med flit **inte** på `/lagenheter`: kartan och korten är redan
tunga på mobilen. Knappen nere till höger stänger av den (localStorage), och vid
`prefers-reduced-motion` finns varken snö eller knapp.

## Ikoner

Favicon och app-ikoner ritas av `scripts/generate-icons.mjs` ur samma symbol som
gränssnittet använder (Lucides `building-2`), så att huset i fliken, på hemskärmen och i
menyn är ett och samma hus. Kör om skriptet i stället för att redigera PNG:erna – de är
resultat, inte källa.

- **Huset fyller ~64 % av plattan.** Det låg tidigare på drygt hälften, och då gick det
  inte att se vad symbolen föreställde i en flik. Måttet gäller husets bläck (22×20 av
  Lucides 24×24-ruta), inte symbolens ruta.
- **Den maskerbara ikonen är en egen fil.** Android klipper ikonen till sin egen form och
  garanterar bara den inre cirkeln på 80 %, så `icon-512-maskable.png` har mindre hus och
  färg ut i kanterna. Rundade hörn och genomskinlighet runt om är plattformens sak.
- **`apple-icon.png` är också fyrkantig och heltäckande.** iOS lägger sin egen rundning
  över hela kvadraten och målar genomskinliga bildpunkter svarta – en ikon med egna
  rundade hörn får svarta hörn på hemskärmen.
- I 16 px byts detaljer mot tjockare linjer. Mindre hus med grövre streck läser bättre än
  ett stort hus vars linjer hamnar mellan bildpunkterna och gråsuddas.

## Kartan

MapLibre GL med gratis vektorkartor från OpenFreeMap (ingen API-nyckel). Tre fällor som
alla kostat tid:

1. **Worker-filen.** MapLibre startar en Web Worker från en separat fil vars adress den
   räknar ut från `import.meta.url`. Under Turbopack pekar den fel, och symtomet är
   lömskt: inga felmeddelanden, stilen laddas, men inga kartrutor hämtas och kartan
   fastnar på "Laddar karta". Därför kopierar `scripts/copy-maplibre-worker.mjs` filerna
   till `public/maplibre/` (körs vid install, dev och build) och komponenten anropar
   `setWorkerUrl()`. Rör inte det vid uppgradering utan att verifiera kartan.
2. **Containerhöjden.** MapLibres CSS sätter `position: relative` på containern och
   laddas efter Tailwind, vilket nollställer höjden om man bara använder `absolute inset-0`.
3. **Markörernas transform.** MapLibre positionerar markörer med `transform`. Animerar
   man `transform` på samma element hamnar alla markörer i ett högerhörn. Animera ett
   inre element i stället.

**MapLibre laddas först när webbläsaren är ledig** (`whenIdle()` i `listings-map.tsx`).
Det är sidans tyngsta skript – runt 260 kB som tar ett par sekunder att köra på en
mobil – och laddades förut direkt vid hydreringen, mitt i sidans första målning.

**Utsnittet vid start** ramar in annonserna, aldrig ett fast zoomläge. Det spelar roll
för mer än överblicken: listan följer kartans utsnitt, så det som ligger utanför rutan
syns inte heller i listan. `MAX_FIT_SPAN_DEG` (7 grader latitud, ungefär halva Sverige)
är taket för hur stort område som ramas in – en rikstäckande kö har annonser från Ystad
till Kiruna, och att få med allt gör varje nål till ett stoft. Blir det för stort ramas
den halva in som har annonserna, med **medianens** latitud i mitten, inte utbredningens
mittpunkt: en ensam annons i Kiruna ska inte dra ramen norrut genom ren tomhet.

Kameran flyttas bara när ramen faktiskt ändrats (`framedRef`). Markörernas `points` byter
identitet varje gång ett hjärta klickas i, och utan spärren hoppar kartan tillbaka till
helhetsbilden mitt i att man tittar på ett kvarter.

## Mobil

- **Menyn glider undan** vid nedåtscroll efter en tröskel och kommer tillbaka vid
  uppåtscroll (`auto-hide-header.tsx`). Den publicerar sin höjd som CSS-variabeln
  `--nav-h`.
- **Kartan är sticky** och ligger alltid på `top: 0`. Den skjuts ned med en `transform`
  lika stor som `--nav-h`. Animera aldrig `top` här: det ger layoutarbete varje bildruta
  och märkbar lagg på iPhone. Ingen `backdrop-blur` på mobil av samma skäl.
- När kartan fastnat **krymper** dess rubrikrad, på alla skärmar och till exakt samma
  höjd som filterraden under den, så att de ser ut som en panel. Den döljs inte. Förut
  vek den ihop sig helt, men då försvann både överblicken och förstora-knappen – och en dold rad
  med en fokuserbar knapp i utlöser dessutom en `aria-hidden`-varning.
- **Sorteringsraden skickas in i kartan som `footer`** och renderas inuti dess
  fastnaglade behållare. Den ska inte vara ett eget sticky-element: då fastnar den på
  `top: 0`, alltså bakom kartan, och hoppar ned först när dess sentinel når toppen.
  Med en gemensam behållare följs de åt utan att någon höjd behöver mätas.
- **Pilarna som fäller in kartan och filtret** sitter mitt i raden från `sm`, men längst
  till höger och mindre på mobil (`ROW_GRID` i `collapse-toggle.tsx`, delat av båda
  raderna så att pilarna står rakt under varandra). I mitten tog de så mycket plats att
  "Rensa" fick krympa till ett ensamt kryss, som ingen förstod. Nu står ordet kvar.
- **Kartan går att vika in manuellt** till bara sin rubrikrad (`collapsed`), skilt från
  `expanded` som styr höjden i utfällt läge. Rubrikraden syns alltid vid scroll.
- Filterpanelen ligger i kartans fastnaglade behållare, mellan kartan och sorteringen.
- **Med filtret utfällt fastnar panelen inte** (`useSuspendSticky()`). Formuläret är
  högre än skärmen; fastnaglat fick det en maxhöjd med egen scrollbar och krympte
  med ett ryck när panelen fastnade, och helt utfällt i en fastnaglad panel hade
  Sök-knappen hamnat utanför skärmen. Fälls filtret ut medan panelen sitter fast
  scrollar sidan upp till panelens plats. Filtret är **ihopfällt från början**, även
  med aktiva filter – sökningen sparas mellan besöken, så filter är nästan alltid aktiva.
- **Sök-raden står kvar i skärmens underkant** medan det utfällda formuläret scrollar
  förbi (`sticky bottom-0` i `filter-panel.tsx`). Det fungerar bara för att panelen
  och den utfällbara rutan har `overflow-clip`: med `overflow-hidden` blir de
  scrollbehållare och raden fastnar mot dem i stället för mot skärmen. Byt inte
  tillbaka. Formuläret har två spalter från `lg` (plats till vänster, bostaden och
  annonserna till höger), i grupper med ram och skugga (`.filter-section`).
- Den fastnaglade behållaren **håller sin plats i flödet** med en uträknad marginal,
  så att listan inte rycker när den fastnar. Det som kan fällas ihop (kartan,
  filterformuläret) märks med `data-sticky-collapsible` och släpper sin plats när
  det krymper, annars blir det ett tomrum mellan panelen och träffarna.
- **Scroll anchoring är avstängt** (`overflow-anchor: none` på `<html>`) medan panelen
  kan fastna. Annars scrollar Chrome sidan uppåt lika mycket som panelen släpper,
  för att hålla listan still – och tomrummet blir kvar. Ta inte bort det utan att
  testa i Chrome.
- **En sökning scrollar tillbaka till panelens plats** om den scrollat förbi
  (`useRevealResults()`), så att de nya träffarna syns direkt under filtret. Man har
  ofta scrollat ned till Sök-knappen, och när formuläret fälls ihop hade listans
  början annars legat ovanför skärmen.
- Fastnaglingen mäts med en sentinel via `IntersectionObserver`, inte genom att läsa
  positioner under scroll.
- **Pekskärm har inget hover.** Första trycket på ett kort markerar huset på kartan,
  andra trycket öppnar annonsen. iOS simulerar `mouseenter` vid tryck, så på enheter med
  `(hover: none)` ignoreras hover-händelserna helt. Vilket kort som är "laddat" ligger i
  delad kontext (`hovered-listing.tsx`), annars räknas ett tryck på ett annat kort fel.

## Bilder

Annonsernas bilder **länkas** från förmedlingarna, vi lagrar bara adresserna i
`Listing.images`. Ingen av dem blockerar hotlinking (kontrollerat med `Referer` från
vår domän).

- Momentum (Syd, Uppsala) ger dem gratis i GraphQL-svaret. `?width=480` är den enda
  storleksparameter CDN:et lyssnar på och tar bilden från ~265 kB till ~83 kB.
  **`imageCdn` blev tomt i december 2026** fast bild-id:na fanns kvar. Varje körning
  skrev då över de sparade bilderna med tomma listor, och ingen Syd-lägenhet klarade
  Instagramurvalet. Bilderna hämtas nu från förmedlingens egen adress när `imageCdn`
  saknas (`<siteUrl>/mypages/image/<id>`).
- Boplats Väst har omslagsbilden på objektsidan och resten på `/objekt/1hand/<id>/photos`.
- HomeQ ger dem i sökresultatet, sorterade på `position`, alltså utan extraanrop.
- **Stockholm har inga bilder i JSON-flödet.** De ligger i `<div class="image-slider">`
  på annonsens egen sida, som därför hämtas en gång per annons. Adresserna står
  teckenkodade i HTML (`entre-&amp;-forrad.jpg`) och avkodas i `parseImages()` –
  okodade ger de 404. Det är enda anledningen
  till att Stockholm behöver extraanrop alls. Ungefär **hälften av Stockholms annonser
  publiceras helt utan bilder**; övriga källor har bild på i princip allt.
- `Listing.imagesCheckedAt` skiljer "annonsen har inga bilder" från "vi har inte försökt
  än". Utan den hämtades de bildlösa om vid varje körning i all evighet, och blockerade
  uppbyggnaden av resten. Bildlösa prövas igen en gång per dygn, ifall förmedlingen
  lägger till bilder i efterhand.
- Annonser utan bilder får en platshållare (`ImagePlaceholder`) med texten "Bilder
  saknas", så att korten blir lika höga och rutnätet inte hackar.

**Klick på en bild förstorar den** (`image-lightbox.tsx`). På skrivbordet en modal med
bilden hel, på telefonen hela skärmen – och där **täcker** bilden skärmen: står telefonen
upp fyller en liggande bild höjden och panoreras i sidled, ligger telefonen ned fyller den
bredden och panoreras i höjdled. Att passa in hela bilden hade gett ett frimärke mellan
två svarta fält. Bilden öppnas centrerad. "Telefon" avgörs av pekskärm och en kort sida
under 640 px, inte av bredden – en liggande telefon är bredare än `sm`.

- **Bilden byts bara aktivt**: pilarna (som alltid finns), piltangenterna, eller en hård
  svepning som börjar när bilden redan står vid kanten åt det hållet. Att panorera fram
  till kanten byter aldrig bild, inte heller när trögheten bär bilden dit.
- Förstoringen ligger **utanför** kortets svepyta i `listing-images.tsx` och stoppar
  sina händelser vid roten. React skickar händelser genom portaler uppåt i
  komponentträdet, och låg den inne i svepytan tolkade kortet varje panorering som en
  svepning och bytte bild.
- Svepningen läses med pekhändelser (`touchstart`/`touchend`), inte pekarhändelser:
  webbläsaren skickar `pointercancel` så fort den själv börjar scrolla.

- Panoreringen är vanlig scroll, inte drag med pekarhändelser: tröghet och studs
  kommer gratis och beter sig som systemet i övrigt.
- Det inre elementet i scroll-behållaren måste vara **`w-max min-w-full`** (och `h-max
  min-h-full` för höjdled). En vanlig
  blockruta blir lika bred som behållaren och växer inte med innehåll som svämmar över,
  och då räknas bara den högra halvan in i scrollbredden: bildens vänstra kant gick inte
  att nå. Centrera aldrig heller med `justify-center` på själva scroll-behållaren, av
  samma skäl.
- Renderas i en **portal till `document.body`**. Korten är `motion.div` med `transform`,
  och ett transformerat föräldraelement gör `position: fixed` relativt kortet.

Korten använder medvetet vanliga `<img>` med `loading="lazy"`, **inte** `next/image`:
Vercels Hobby-plan har en månadskvot för bildoptimeringar som ~1 400 annonser med flera
bilder var skulle äta upp i onödan, och bilderna är redan färdigskalade hos källan.

## Listan och kartan

I **inloggat läge** hämtas hela träfflistan i en enda fråga och skickas till webbläsaren,
som sköter både filtrering efter kartans utsnitt och sidbläddring (`listings-browser.tsx`).
Hela Stockholm är ~43 kB brotli, mindre än ett enda annonsfoto, så det är billigare att
skicka allt än att fråga servern varje gång kartan flyttas.

Räkningen ser annorlunda ut för en **rikstäckande** kö: HomeQ har tusentals aktiva
annonser, och `MAX_LISTINGS` (2 000) rader väger ~2,5 MB rått och ~234 kB brotli, mest
bild-URL:er (drygt halva payloaden). Det är fortfarande en enda hämtning, men det är
sidans tyngsta post – börja där om annonslistan känns seg, inte i antalet frågor.

- **Att panorera kartan, byta sida eller ändra antal per sida kostar noll anrop.**
  Gör det inte till serveranrop igen: en enda panorering hade då blivit en full sidladdning.
- Det tog samtidigt bort tre frågor per sidvisning (antal, antal nya, och en separat
  hämtning för kartan) – de räknas nu fram ur listan som redan är hämtad.
- Sorteringen ligger kvar på servern. Listan kommer sorterad, och både filtrering och
  paginering i webbläsaren bevarar ordningen.
- Annonser utan koordinater filtreras aldrig bort av kartutsnittet; de ska inte försvinna
  för att förmedlingen saknar position.
- Antal per sida (12/24/48/72/96) är en ren webbläsarinställning i localStorage,
  se `page-size.ts`. Alla är delbara med 12, så att en full sida slutar med en
  full rad i alla visningar (1–4 kolumner). Lägg inte till ett val som inte är det.

**Ordningen är karta, filter, sortering**, alla i kartans fastnaglade behållare
(`belowMap` och `footer` i `ListingsMap`).

**Sökningen finns kvar mellan sidbyten** (`src/lib/saved-search.ts`). Filter och
sortering bor i adressen, men menyns "Lägenheter" pekar på `/lagenheter` utan
parametrar. Varje sökning sparas därför i en cookie per kö, skriven i webbläsaren
precis innan navigeringen (`useListingsNavState(market)`), och servern använder den
när adressen saknar både filter och sortering. Det måste vara en cookie: med
localStorage hade listan först hämtats ofiltrerad och sedan en gång till. Att
cookien skrivs *före* anropet är det som gör att "Rensa" fungerar – den går till
`/lagenheter` och skriver samtidigt en tom sökning. En bevaknings träffar
(`?bevakning=`) sparas inte. Den återställda sökningen skrivs in i adressen med
`history.replaceState`, utan ny hämtning. Next tror då fortfarande att sidan är hämtad
för `/lagenheter`, så en rensning därifrån måste begära `router.refresh()`
(`useListingsNavState`) – annars krävs två tryck på "Rensa".

**Kommun och stadsdel kan väljas eller uteslutas** (`uteslutKommuner`,
`uteslutStadsdelar`), med en växel "Visa valda / Uteslut valda" per fält. Regeln står
på två ställen som måste säga samma sak: `filtersToWhere()` för listan och
`listingMatches()` för bevakningarnas notiser – annars notifierar en bevakning om
annat än listan visar för samma filter. Bevakningar sparar läget i egna kolumner.
Lägena räknas inte som egna filter i siffran bredvid "Filter", och nollställs när
inget är valt. Uteslutna kommuner tar sina stadsdelar med sig ur stadsdelsväljaren.

**"Rensa" i filtrets rubrikrad nollställer allt** – filter, lägen och sortering – efter
en bekräftelse, och skriver samtidigt en tom sparad sökning. Kommun och stadsdel har
dessutom var sin "Rensa", som bara tömmer fältet i formuläret (gäller vid nästa
sökning). Formuläret har filtren som `key` och byggs om när de ändras: fälten läser
filtren bara när de monteras, och visade förut kvar de gamla valen efter en rensning
trots att listan redan var tom på filter.

**Sparade sökningar** (`SearchPreset`, `search-preset-actions.ts`) är filter och
sortering under ett namn, per kö. De notifierar inte och kräver därför inte Pro –
notiserna är det Pro säljer. Sökningen sparas normaliserad (`normalizeSearch()`), så
att den som gäller kan markeras oavsett parametrarnas ordning. De nås överst i det
utfällda filtret, **ihopfällda bakom en egen rad** – utfällda tog de så mycket plats
att det inte syntes var sökfälten började – och, från `sm` och uppåt, via "Sparade sökningar" i filtrets
rubrikrad (hela ordet: "Sparade" bredvid "Filter" lästes som ett filter). På en
telefon får rubrikraden inte plats med en knapp till utan att "Bevaka" krymper till
en ikon, och under `lg` är knappen bara ikon och antal. Med formuläret ihopfällt
fäller knappen ut en remsa; med formuläret utfällt fäller den ut raden överst i
det och scrollar dit. Att fälla ut formuläret stänger remsan, så att knappen inte byter utseende
av sig själv. Att ta bort en sparad sökning kräver bekräftelse
(`ConfirmDialog`) – krysset bredvid namnet är lätt att träffa av misstag. Att välja en sparad sökning fäller ihop formuläret: fälten läser filtren
bara när de monteras.

**Utloggat läge har kvar serverpaginering** och sitt eget tak, eftersom det ändå saknar
filter och sortering.

## Favoriter

Pro-användare kan spara annonser (`Favorite`). De nås under fliken Favoriter på
`/bevakningar` och ligger kvar tills användaren tar bort dem eller annonsen städas bort.
Favoriter kan spänna över flera köer, så chansen räknas mot kötiden i den kö annonsen
faktiskt tillhör.

Favoritläget ligger i `hovered-listing.tsx`, alltså samma delade kontext som hovern.
Det är därför hjärtat på kortet och hjärtat på kartans markör ändras i samma ögonblick.
Kartan bygger **inte** om sina markörer när en favorit ändras – de kan vara 1 500 – utan
lägger till eller tar bort hjärtat på just de markörer det gäller, precis som
hover-markeringen fungerar.

## Annonssidan

`/lagenheter/<id>` visar en enskild annons med bilder, nyckeltal, chans, karta och en
knapp till förmedlingens annons. **Mail och push länkar hit, inte till förmedlingen**,
så att klicken landar på hittalyan.se. Förmedlingens länk finns kvar i mailet, men liten
och blek allra längst ned. Adressen byggs av `listingPath()` i `src/lib/listing-page.ts`,
som kodar id:t (kolonet i `stockholm:123`).

- **Utloggade får samma fördröjning som i listan.** Är annonsen yngre än
  `PUBLIC_DELAY_HOURS` visas bara en inloggningsruta – inte ens adressen, inte heller i
  sidans titel – annars hade sidan varit en väg runt strypningen.
- Inloggningen tar `?next=` och skickar tillbaka till annonsen efteråt. `safeNext()`
  släpper bara igenom adresser på den egna sajten, så att inloggningen inte blir en
  öppen omdirigering.
- **Korten och kartans popup leder också hit**, i samma flik. Bilden på kortet ligger
  utanför länken, så ett tryck på den förstorar fortfarande bilden. På pekskärm gäller
  samma två tryck som förut: det första markerar huset på kartan, det andra öppnar
  sidan. Det första trycket bär `data-no-page-loader`, annars hade laddningshuset
  (som lyssnar på alla interna länkklick) tänts av ett tryck som inte navigerar.
- **Listan står kvar där man lämnade den** (`src/lib/list-view.ts`). Sida, kartutsnitt,
  scrollläge och favoritläget ligger i React och hade annars nollställts – man hade
  hamnat överst på sida 1 efter varje annons. Läget sparas i sessionStorage vid klicket
  och plockas när listan monteras igen, men bara om träfflistan är densamma
  (`listSignature()`). "Alla lägenheter" går bakåt i historiken om man kom från
  listan, och är en vanlig länk om man kom från ett mail.
- Popupens rader är HTML-strängar; kartan fångar klicken och navigerar med
  `router.push`, annars hade varje klick blivit en hel sidladdning.

## Instagram

Inlägg på @hittalyan med lediga lägenheter: annonsens bilder och sist en slutbild.
Koden ligger i `src/lib/instagram/`.

- **Schemat** (`schedule.ts`, svensk tid även sommartid): Stockholm kl. 9 och 18
  varje dag, övriga köer kl. 19 en dag i veckan – måndag Bo Väst, onsdag Bo Syd,
  fredag Uppsala, söndag HomeQ. Varje tid är ett eget `InstagramPost` med `market`
  och `slotAt`, och ett unikt index på paret gör att samma plats aldrig skapas två
  gånger, hur många anrop som än kommer samtidigt.
- **Ägaren får förslagen kl. 7** (`planToday()`): dagens platser skapas med fem
  alternativ var (`options`), och ett mail med alla alternativ går till
  `CONTACT_EMAIL`. Har en kö två platser samma dag delas dess bästa lägenheter ut
  varannan, så att ingen lägenhet står på två platser. Mailet går ut **varje
  morgon**, också när ingenting gick att skapa – då med förklaringen. Det bokförs i
  `InstagramPlanMail` (en rad per svensk dag), så att en tom dag inte ger ett mail
  varje halvtimme. Förut gick mailet bara ut när något skapats, och 22 dec kom inget
  alls: det gick inte att se skillnad på "inget att visa" och "något är trasigt".
- **Granskningssidan** `/instagram/<id>?t=<nyckel>` – länken i mailet. Där väljs ett
  av alternativen (`choose()`), "Föreslå nya" slumpar fram fem andra (`reroll()`),
  texten går att ändra och spara, "Publicera nu" går ut direkt och "Publicera inte"
  stoppar platsen. Länken fungerar utan inloggning; nyckeln i adressen är
  behörigheten. Allt sker med POST, så att mailtjänsters förhämtning av länkar aldrig
  kan publicera något.
- **Gör ägaren ingenting publiceras alternativ 1 på sin tid** (`publishDue()`).
  `instagramTick()` skapar dagens platser och publicerar det som är dags; båda
  cron-endpointerna anropar den. GitHub-jobbet anropar `/api/cron/instagram/publish`
  var 30:e minut, så ett inlägg går ut någon gång inom en halvtimme efter sin tid.
  Vercels två cron (06.05 och 18.15 UTC) är reserver. Ett per anrop – publiceringen
  tar upp till 30 sekunder. Har det valda alternativet tagits bort hos förmedlingen
  tas nästa. En plats som inte publicerats sex timmar efter sin tid
  (`LATE_PUBLISH_MS`) går ut i stället för att publiceras mitt i natten; en som
  misslyckats går att pröva igen i ett dygn. Ägaren får ett mail efteråt, med länken
  eller med felet.
- **En plats i schemat väntar inte på något beslut** – den har redan ett val och går ut
  av sig själv. Adminportalen visar den därför som "Publiceras 18:00" med länken
  "Ändra", inte "Väntar på beslut". Det gör bara förslag som tagits fram för hand.
  Klockslagen visas i svensk tid (`formatStamp()`, `formatClock()`); servern kör i UTC.
- **Aldrig utsatta områden.** `areas.ts` släpper igenom **hela kommuner** – hela
  Stockholms län, Göteborg, Uppsala och Skåne med kranskommuner – och spärrar bara
  Polisens utsatta och särskilt utsatta områden (lägesbilden 2025-12-01, regionerna
  Stockholm, Väst, Mitt och Syd). Ägarens beslut 22 dec 2026: aldrig hela kommuner
  eller stadsdelar runt omkring. Förut stod bara namngivna stadsdelar med i
  Stockholm, Göteborg, Uppsala, Malmö och Helsingborg och tolv kommuner i Stockholms
  län inte alls, och då klarade fem områden i hela länet reglerna. Områdena spärras
  både på namn (stadsdel och adress, per kommun: Österåker har en Gottsunda) och på
  **koordinater** (`NEVER_NEAR`, mittpunkt och radie), eftersom förmedlingens
  stadsdelar ibland är större än Polisens områden – Visättravägen 32 står som
  "Flemingsberg". Kommuner utanför köernas regioner (Gävle, Västerås) står inte med:
  de hade fått fel regionhashtagg. Kommer en ny lägesbild, uppdatera listorna och
  mittpunkterna.
- **Innerstaden först** (`tierOf()` i `areas.ts`). Varje kommun har nivåer från 0
  (Vasastaden, Östermalm, Södermalm, Kungsholmen, Gamla stan …) och utåt (Essingeöarna,
  Hammarbyhöjden, Johanneshov; sedan Bromma och söderort; sedan kranskommunerna). Samma
  sak i Göteborg, Uppsala och Malmö. I Stockholms län är allt mer än 25 km från city
  (`STOCKHOLM_FAR_KM`: Södertälje, Märsta, Stavsnäs) **helt borta**, och nivån höjs efter
  avståndet (`STOCKHOLM_TIER_KM`), eftersom HomeQ sällan skriver stadsdel. **Stockholmsinläggen
  tar även HomeQ:s lägenheter i länet**: nära stan har förmedlingen bara en handfull områden
  med bilder, HomeQ över hundra hus. Banderollen följer lägenhetens kö, inte platsens. En
  innerstadslägenhet med fyra bilder visas före en förortslägenhet med nio. Inom en
  nivå avgör bilder, balkong och storlek (`scoreOf()`), och "Föreslå nya" slumpar inom
  nivån i stället.
- **Urvalet** (`select.ts`): inga specialköer, alla storlekar, minst fyra bilder – två i
  innerstaden och närmaste ringen (nivå 0–1, ägarens beslut 23 dec 2026: med fyra
  bilder som krav klarade ingen innerstadslägenhet urvalet) – äldre än
  `PUBLIC_DELAY_HOURS` (annars hade inlägget gått runt fördröjningen för utloggade)
  och minst två dagar kvar att söka – på nivå 0–2 räcker det att sista dagen är i morgon,
  eftersom annonserna där ofta ligger ute bara tre till fem dagar. **En annons publiceras aldrig två gånger**: den
  föreslås inte igen, och `publishPost()` vägrar om den, eller en annan lägenhet i samma
  hus, redan är publicerad. **Det som redan föreslagits kommer sist** (`Candidate.seen`,
  `InstagramPost.seen`; samma hus och rum räknas som samma), men stryks inte: med ett förbud
  28 dec 2026 tog förslagen slut efter några tryck på "Föreslå nya". **Samma foton inom 30 dagar räknas också som
  samma lägenhet** (`alreadyPublished()` i `repeats.ts`): nybyggen läggs ut på flera adresser
  med samma foton, uppladdade på nytt för varje annons. Fotonas innehåll jämförs därför, inte
  adressen, både när förslag tas fram, när granskningssidan öppnas, vid val och vid publicering. Fingeravtrycken sparas i
  `InstagramPost.photoKeys`, eftersom fotona försvinner med annonsen. Samma hus
  visas inte heller igen – förmedlingarna lägger ofta ut tio likadana lägenheter på en
  adress. Alternativ i ett inlägg som väntar är upptagna.
- **Spridning** (`rest` och `spread()` i `select.ts`). Ett område (kommun +
  stadsdel) vilar i `AREA_REST_DAYS` (4) dagar efter att det publicerats eller medan
  ett inlägg därifrån står på tur – nybyggen läggs ut på många adresser, och Väsjön
  kom tillbaka som förslag 1 tre dagar efter att Väsjön publicerats. Ett alternativ
  som inte valdes vilar i `PROPOSAL_REST_DAYS` (3) dagar, annars toppar samma
  lägenhet varje morgon. **Läget går före vilan** (`ranked()`): först det som ligger nära
  och är fritt, sedan nära men vilande, sedan redan föreslaget, sist det som ligger långt ut. Det var tvärtom till
  28 dec 2026, och då blev det Södertälje och Sigtuna varje dag. "Föreslå nya" lägger de
  nuvarande områdena sist bland de nära, men utesluter dem inte. Ett område
  står högst en gång per dag och kö, både inom ett inlägg och mellan dagens
  platser. Ett nyligen publicerat område blir **aldrig alternativ 1** i en plats som
  går ut av sig själv. Finns bara vilande områden **hålls** platsen i stället
  (`manual` med `slotAt`): den får de vilande områdena, längst sedan visat först,
  men publiceras bara om ägaren klickar, och mailet säger det. Stockholm har ofta
  bara fem–sex godkända områden med fyra bilder, och 22 dec hade alla visats
  senaste veckan – då blev båda platserna tomma.
- **Köns banderoll** i övre vänstra hörnet av första bilden, 124 px hög (förstorad
  23 dec 2026, kön syntes dåligt i flödet), med förmedlingens hela
  namn: "Stockholms / Bostadsförmedling" och "Uppsala / Bostadsförmedling" på två
  rader, "Boplats Väst", "Boplats Syd" och "HomeQ" på en. `BANNER_VERSION` står i
  första bildens adress, så att en omritad banderoll inte döljs av CDN:ets cache. Text går inte att rita på Vercel – funktionerna har inga
  typsnitt – så banderollerna ritas i förväg av `node scripts/instagram/banners.mjs`
  till `banners.generated.ts`. Kör om skriptet i stället för att redigera filen.
- **Nya förslag mitt på dagen.** "Nya förslag för dagens inlägg" i adminportalen
  (`replanToday()`) ger dagens platser som inte gått ut nya alternativ enligt
  reglerna som gäller nu, och skickar ett nytt mail. För när reglerna ändrats efter
  morgonens mail. Ersätter ägarens val och ändrade text, och kräver bekräftelse.
- **Fler förslag för hand.** Adminportalen har en knapp per kö, och annonssidan en
  "Föreslå på Instagram" för admin. Sådana förslag har `manual` satt och saknar
  `slotAt`: de publiceras bara när någon klickar, och läggs undan efter tre dagar.
  Annonssidan säger också om annonsen inte klarar reglerna eller redan föreslagits.
  `manual` betyder alltså "publiceras bara när någon klickar", inte bara "för hand":
  `publishDue()` hoppar över dem, och adminportalen visar dem som "Väntar på beslut".
- **Länk i bio.** Länkar i inläggstexter går inte att klicka på. Profilens länk ska
  peka på `https://www.hittalyan.se/instagram`, som listar de publicerade inläggen och
  leder vidare till varje annons.
- **Bilderna** görs kvadratiska av `/api/instagram/bild/<inlägg>/<n>.jpg?l=<annons>`
  (sharp): hela fotot på en suddig kopia av sig själv. **Första fotot visas två
  gånger**, med banderoll och sedan rent (`&b=` i adressen styr banderollen), så att
  det syns helt. Därför tar ett inlägg högst åtta foton (`MAX_PHOTOS`): åtta, den rena
  kopian och slutbilden är Instagrams tak på tio. Instagram hämtar dem själv vid
  publiceringen, så det går inte att publicera från localhost. Routen tar bara bilder
  som står på ett inlägg, aldrig en adress utifrån. `?l=` måste vara den valda
  lägenheten: bilderna cachas ett dygn, och utan den hade ett byte av alternativ
  visat – och publicerat – förra lägenhetens bilder. Slutbilden `public/instagram/slutbild.jpg` ritas av
  `node scripts/instagram/slutbild.mjs` – kör om skriptet i stället för att redigera den.
- **Bilderna kontrolleras före publiceringen** (`checkImages()` i `graph.ts`): vi hämtar
  varje bild själva först. Kan Instagram inte hämta en bild svarar den bara "Det gick
  inte att skapa objektet" utan att säga vilken. Routen har `s-maxage`, så kontrollen
  värmer dessutom Vercels CDN och Instagram slipper vänta på att varje foto renderas.
  Ett foto som inte går att hämta **hoppar publiceringen över**, så länge första
  bilden (banderollen), slutbilden och minst tre foton finns kvar. En enda trasig
  adress fällde förut hela inlägget, och en plats som misslyckats publiceras inte av
  sig själv igen – 09-inlägget 21 dec. blev aldrig av för en bild.
- **Ett fel från Meta betyder inte att inlägget saknas.** 22 dec svarade
  publiceringen 403 "Application request limit reached" (kod 4/2207051) i samma
  sekund som inlägget kom upp på kontot. Efter ett fel letar `publishCarousel()`
  därför efter inlägget bland kontots senaste (samma text, publicerat efter
  starten). `recoverFailed()` stämmer av misslyckade platser mot kontot vid varje
  körning, och `publishPost()` gör samma koll innan en misslyckad plats prövas
  igen – annars blir "Försök igen" en dubblett. Statuskollen väntar 2,5 s före
  första frågan, så att appens låga tak för anrop i utvecklingsläge räcker.
- **Metas fel visas i sin helhet** (`describeGraphError()`): steg, kod/underkod, teknisk
  text och `fbtrace_id`. Användartexten är densamma för många olika fel och säger
  ingenting på egen hand.
- **Bilderna är förmedlingens och hyresvärdens.** Ägaren har valt att visa dem ändå,
  med källan angiven i texten. Kommer en anmälan om upphovsrätt, ta bort inlägget.
- **API:t:** `INSTAGRAM_ACCESS_TOKEN` är en systemanvändarnyckel från Meta-appen
  "Hitta Lyan publicering" (Unified login, företagsportföljen Hitta Lyan) och går
  aldrig ut. Den fungerar bara mot **graph.facebook.com**, inte graph.instagram.com.
  `INSTAGRAM_USER_ID` är kontots id. Taket är 100 inlägg per dygn. Instagram tillåter
  högst fem hashtaggar per inlägg.
- Granskningssidan är ett ägarverktyg och finns bara på svenska, som driftmailen.
  `/instagram` är publik och finns på båda språken.

## Sökmotorer

- **`publicMetadata()`** (`src/lib/seo.ts`) ger varje öppen sida egen titel, beskrivning och
  kanonisk adress. Nya öppna sidor ska använda den. Sätt aldrig `alternates` i
  rotlayouten, den ärvs. Texterna ligger under `meta` i ordlistorna, och annonssidans
  byggs av rum, yta, hyra och sista dag. Inga `keywords`: Google läser dem inte.
- **Stadssidorna `/hyresratter/<stad>`** (`src/lib/cities.ts`) finns för att listan väljer kö
  med en cookie: en robot ser bara Stockholm. De visar kommunens annonser från alla källor,
  medianhyra per storlek och områden. Alla ser samma sida, så fördröjningen för utloggade
  gäller även inloggade där, och svaret sparas tills hämtningen förnyar det. Håll dem
  lätta: ingen karta, inga listkort, ingen förhämtning.
- **Borttagna och låsta annonser har `noindex`.** Lås aldrig upp uppgifter i metadata som
  utloggade inte får se på sidan.
- **`robots.ts`** spärrar inloggade sidor och några datainsamlande robotar. Spärra aldrig
  hela `/api/`: Instagram hämtar inläggens bilder därifrån.
- **`sitemap.xml/route.ts`** listar öppna sidor och förmedlingarnas annonser, men inte HomeQ
  (sextusen kortlivade sidor kostar CPU-tid) och inget yngre än `PUBLIC_DELAY_HOURS`.

## Cookies och statistik

Fem slags cookies sätts utan att fråga, för att tjänsten ska fungera: sessionscookien,
språkvalet, vald förmedling, den senaste sökningen per kö (`hl_search_<kö>`) och svaret
i cookierutan (`hl_consent`). De kräver inget samtycke.

Google Analytics gör det. Den laddas därför **inte alls** förrän användaren aktivt sagt
ja, och samtyckesbannern visas bara när `NEXT_PUBLIC_GA_ID` är satt – finns ingen mätning
finns inget att samtycka till, och då ska ingen banner störa.

**Svaret ligger i en cookie som servern sätter** (`POST /api/consent`, ett år), och
rotlayouten läser den och skickar in den i rutan. Det låg förut i `localStorage`, och
då "kom rutan upp hela tiden": servern kände inte till svaret och ritade rutan i varje
sida tills JavaScript hunnit läsa det – på en telefon syntes den – och Safari raderar
det skript har sparat efter sju dagar utan besök. En cookie som servern satt får leva
sin tid ut. Gamla svar i `localStorage` flyttas över vid nästa besök. Svaret läses i
webbläsaren med `useSyncExternalStore`, vilket ger synk mellan flikar. Hemskärmsappen
och appars inbyggda webbläsare (Instagram, Gmail) har egna cookies och frågar en gång
var. Sidvisningar skickas manuellt
eftersom App Router byter sida utan omladdning (`analytics.tsx`):

- **gtag-kön läggs upp direkt vid ja**, före Googles skript. Sidvisningen skickades
  förut innan skriptet fanns, och landningssidan räknades aldrig.
- **Första sidvisningen skickas av `config`**, med rensad adress; komponenten skickar
  bara vid sidbyten därefter. Taggen är en Tag Manager-behållare och struntar i
  `send_page_view: false` – med en egen sidvisning till räknades varje landningssida
  dubbelt, den ena med hela frågesträngen.
- **En sidvisning per sökväg**, inte per frågesträng. Listan skriver in den sparade
  sökningen med `replaceState`, och då räknades `/lagenheter` dubbelt.
- **I GA ska "Sidändringar baserat på webbläsarhistorik" vara avslaget** (Förbättrad
  mätning under dataströmmen). Annars räknar GA själv varje sidbyte en gång till.
- Ett nej eller återkallat ja gäller direkt: `ga-disable-<id>` sätts och `_ga`-cookiesarna
  tas bort. Allt som rör annonser är avslaget i Consent Mode – samtycket gäller statistik.
- **Frågesträngen skickas inte till Google** (`cleanLocation()`), bara `utm_*` och `gclid`.
  Den bär sökfilter, Stripes `session_id` och nyckeln i Instagram-granskningens länk.
- **`sign_up` och `purchase`** skickas med `trackEvent()` (`src/lib/analytics.ts`), för att se
  vilken kanal som ger konton och köp – antalet finns redan i databasen och Stripe. Händelser
  före gtags start eller före svaret i rutan läggs i kö: tacket efter köp ritas före
  `Analytics`, så dess effekt körs först. Köpet skickas en gång per flik, med kassans
  sessions-id som `transaction_id`. Inga personuppgifter, bara plan och belopp.
- **Inställningar i GA:s Tag Manager-vy måste publiceras** (Skicka → Publicera). Taggen är en
  behållare: intern trafik, oönskade hänvisningar och liknande låg sparade men opublicerade,
  och nådde aldrig sajten. Kontrollera med `curl` mot `gtag/js?id=<mät-id>` – domänerna
  står där som reguljära uttryck (`checkout\.stripe\.com`).
- `NEXT_PUBLIC_GA_ID` bakas in vid bygget. Efter att den satts i Vercel krävs en ny deploy.
- **Ansvarsfriskrivningen beskriver allt ovan** (`disclaimer.sections.cookies`, som
  bannerns "Läs mer" länkar till): vilka cookies, att sökningar inte skickas, Google som
  mottagare, att konton och köp syns (plan och belopp, inte vem) och 14 månaders lagring. Ändras koden eller lagringstiden i GA ska texten följa med.

## Pollning

`runPoll()` kör `runMarketPoll()` för varje förmedling i tur och ordning: hämtar,
lägger till nya annonser, uppdaterar ändrade (kötidsstatistik, antal sökande och sista
dag ändras över tid), avaktiverar borttagna och notifierar matchande bevakningar.
Frågorna är batchade eftersom serverless-funktioner har kort tidsgräns. En hel körning
tar ungefär 20–25 sekunder.

- **Hämtningen körs på GitHubs maskin**, inte på Vercel: `poll.yml` kör
  `scripts/poll-cron.ts`, samma kod mot samma databas. Vercels gratisnivå har fyra timmars
  CPU-tid per **rullande 30 dagar** (inget månadsskifte), delat mellan ägarens alla projekt,
  och hittalyan stod för 71 % när mailet om 75 % kom i december 2026.
  - **Loggen är publik.** Skriptet tystar allt koden skriver och loggar bara antal och
    felkoder: ett fel från Resend kan bära en mailadress. Orsaken står i adminportalen.
  - Hemligheterna i GitHub ska ha **samma värden som i Vercel**. Fel VAPID-nycklar gör att
    ingen push går fram. Saknas en obligatorisk hemlighet körs inget på GitHub.
  - **Vercel är reserven**: blir hämtningen inte klar anropas cron-endpointen som förut.
    Det som redan hämtats står inte på tur och hoppas över. Utan hemligheten `DATABASE_URL`
    går allt via Vercel. Reserven syns som en varning i körningen under Actions.
  - En källa som krånglar tas **inte** om via Vercel: felet är bokfört och larmas som vanligt.
  - Instagram körs kvar på Vercel men väcks bara när `instagramNeedsTick()` säger att det
    finns något att göra. Får `instagramTick()` en ny uppgift måste villkoret följa med.
- **Reserven anropar en förmedling i taget** (`?market=<kod>`), så att var och en får
  hela funktionens 60 sekunder för sig. När alla trängdes i samma anrop slog
  bildhämtningen i taket och Vercel svarade 504.
- **`DEFAULT_RUN_MS` gäller hela körningen**, inte bara extraanropen. Listhämtningar och
  databasskrivningar räknas in – de är långsammare i produktion än lokalt, och det var
  precis det som missades första gången. Hinner inte en förmedling med hoppas den över
  och tas nästa körning (`skipped` i svaret).
- **Adminsidan har `maxDuration = 60`.** Knappen "kör hämtning" är en server action mot
  den sidans route, och en hel körning tar 20–25 sekunder – mer än Vercels standardgräns.
- **Tidsbudgeten för extraanrop delas.** `EXTRA_FETCH_BUDGET_MS` i `poll.ts` ligger med
  marginal under `maxDuration` (60 s) i cron-endpointen, och delas bara mellan de källor
  som satt `usesFetchBudget` (Stockholm och Väst). En källa kan aldrig svälta dem som
  kommer efter. Använd **inte** fasta tak per körning för hur många nya annonser som får
  hämtas: det gjorde att hela utbudet inte syntes förrän efter flera pollningar.

- **Bara aktiva annonser läses i sin helhet.** Av de inaktiva läses bara id:t, som
  behövs för att en annons som dyker upp igen inte ska notifieras som ny. De inaktiva
  ligger kvar i 90 dagar och blir hos HomeQ snabbt fler än de aktiva; att läsa alla
  deras kolumner varje halvtimme åt av Neons månadskvot för datatrafik (5 GB).
- **Körningarna är oberoende.** Går Boplats Väst ned ska Stockholm ändå uppdateras. Fel
  samlas i `failed` och kastas bara om ingen enda förmedling gick att hämta.
- **Ett tomt svar behandlas som fel**, inte som en tom bostadskö. Utan den spärren hade
  en sådan körning avaktiverat allt vi har för den förmedlingen.
- **Spärr mot massavaktivering** (`MAX_DEACTIVATE_SHARE`): saknas mer än hälften av en
  kös aktiva annonser i svaret **trots att deras sista dag inte har passerat**, stoppas
  avaktiveringen och körningen markeras röd. Nya annonser, uppdateringar och notiser går
  igenom som vanligt. Villkoret om sista dag är avgörande: förmedlingarna publicerar i
  klump och annonserna går ut i klump (en vanlig vecka i Stockholm: 68 annonser med samma
  sista dag, 92 två dagar senare, av ~270). Första versionen räknade alla som försvann,
  slog till på Boplats Väst vid en vanlig utgång och fortsatte slå till i varje körning.
  Ett stympat svar saknar annonser med sista dag långt fram – det är den signalen som
  räknas. Källor utan sista dag (HomeQ) räknas rakt av. Köer under 20 aktiva undantas.
  **Godkänn** en stoppad avaktivering med "Hämta annonser nu" i adminportalen
  (`runPoll({ force: true })`), efter att ha kollat källan.
- **Larm en gång per incident** (`src/lib/poll-health.ts`), via mail till `ALERT_EMAIL`
  (standard `CONTACT_EMAIL`): när en kö misslyckats tre körningar i rad, direkt när
  spärren slår till, och en gång när kön fungerar igen. Vercels dagliga körning larmar
  dessutom om GitHubs schema slutat anropa (åtta timmar utan körning, med plats för nattpausen) – GitHub pausar
  schemalagda jobb i publika repon efter 60 dagar utan aktivitet. Det hände 28 nov 2026.
  Jobbet `keepalive` i `poll.yml` slår därför på workflowet via API:t den 1:a och 15:e
  varje månad, vilket nollställer räkningen. Det hjälper bara så länge jobbet är igång –
  ett redan pausat jobb måste slås på för hand under Actions.
- **Cron-endpointens statuskod säger om kedjan fungerar, inte om källan gör det.** Ett
  bokfört fel hos en förmedling ger 200 med `"ok": false` (appen larmar själv); bara ett
  fel i vår egen kedja, som inte ens går att skriva ned, ger 500 och gör GitHub-jobbet
  rött. Förut gav ett fel hos Väst ett rött jobb och ett mail från GitHub varje halvtimme.
- **Varje kö har sin egen takt** (`MarketInfo.pollEveryMinutes`): förmedlingarna var
  30:e minut, HomeQ en gång i timmen. Cron anropar ändå var 30:e minut och en kö som
  inte står på tur hoppas över (`notDue` i svaret). Takten räknas från senaste
  *lyckade* körning, med 15 minuters marginal eftersom GitHubs schemaläggning ofta är
  sen. Förmedlingarna ska stå kvar på 30: Bostadssnabben och Bostad Direkt förmedlas
  utan kötid, där avgör snabbheten. Manuella körningar kör alla köer oavsett takt.
- **Första körningen mot en tom marknad skickar inga notiser.** Annars hade alla fått
  hundratals mail när en ny stad läggs till. Spärren gäller per marknad, behåll den.
- `Notification` har unikt index på `(watchId, listingId)`, så samma annons kan inte
  notifieras två gånger för samma bevakning.
- **Notisen skrivs ned innan den skickas.** `recordWatchMatches()` sparar en `Notification`
  med `attempts = 0`, och `deliverPending()` sköter all sändning – både det som nyss
  skrevs ned och det som inte gick fram tidigare. Tidigare skrevs raden *efter*
  sändningen och alltid som avklarad: gick mailet inte fram (Resend nekade adressen,
  `RESEND_API_KEY` saknades, nätverket small) var notisen borta för gott, eftersom
  annonsen inte längre är ny nästa körning. Vänd inte på ordningen igen.
- Leveranskön försöks om i högst **sex försök inom ett dygn** (`NOTIFY_MAX_ATTEMPTS`,
  `NOTIFY_RETRY_WINDOW_MS`). Efter det är annonsen ändå gammal nyhet, och en död adress
  ska inte malas i evighet. Felet ligger kvar i `emailError`/`pushError`.
- **Sändningarna kastar aldrig.** `sendWatchEmail()` och `sendWatchPush()` returnerar
  `DeliveryResult`. Ett nätverksfel hos Resend fick förut hela körningen att markeras som
  misslyckad, mitt i, med annonserna redan sparade.
- Adminportalen visar **ej levererade notiser** per körning och totalt senaste dygnet.
  Är den rutan röd ligger felet i mailet eller pushen, inte i hämtningen.
- **Nattpaus kl. 01–06 svensk tid**, i `poll.yml` och inte i appen, så att funktionen
  inte ens väcks. Den sparar Vercels CPU-tid. Börja den inte tidigare: Stockholm släpper
  annonser runt midnatt. Manuell körning går alltid.
- Schemat: **GitHub Actions kör var 30:e minut** (`.github/workflows/poll.yml`), inte Vercels
  cron, eftersom Hobby-planen bara tillåter en körning per dygn. Actions-minuter är
  gratis på publika repon. GitHubs schemaläggare är ungefärlig: körningar kommer sent och
  ibland inte alls, vilket är ofarligt eftersom varje körning tar igen det som missats.
  `vercel.json` har en daglig körning som skyddsnät och som vakt för schemat.
- Anropet använder `curl --location`. Utan det svarar apex-domänens 308-omdirigering och
  curl skulle rapportera framgång utan att någonsin nå endpointen.
- Endpointen kräver `Authorization: Bearer $CRON_SECRET`.

## Miljövariabler

Se `.env.example` för hela listan. Värda att känna till:

`ADMIN_EMAILS` (blir admin vid registrering) · `TRIAL_DAYS` (0 stänger av provperiod) ·
`PUBLIC_DELAY_HOURS` (fördröjning för utloggade) · `CRON_SECRET` (måste matcha GitHub-
secreten `CRON_SECRET`, och `APP_URL` där ska vara `https://www.hittalyan.se`) ·
`RESEND_API_KEY` (utan den loggas mailen bara i konsolen, vilket är praktiskt lokalt) ·
`NEXT_PUBLIC_GA_ID` (tom = ingen mätning och ingen cookiebanner) ·
`CONTACT_EMAIL` (dit kontaktformuläret går, standard hittalyanse@gmail.com, och dit
dagens Instagramförslag mailas kl. 7) · `INSTAGRAM_ACCESS_TOKEN` och `INSTAGRAM_USER_ID` (se Instagram). Dit går också
ett kort mail om varje nytt konto (`databaseHooks.user.create.after`) och varje köp i
kassan (`purchaseNotice()` i webhooken), via `sendOwnerNotice()`. Förnyelser och planbyten
i kundportalen ger inget mail. Utskicket görs med `after()` och kastar aldrig: ett mail
som inte går fram får inte stoppa en registrering eller få Stripe att skicka om.

Prismas migreringar går via `DATABASE_URL_UNPOOLED` när den finns (Neons direktanslutning),
runtime använder `DATABASE_URL` (poolad).

## Att känna till

- **Resend kan bara skicka till kontots egen adress** tills en domän verifierats i Resend.
  Andra användare får alltså inga mail förrän `hittalyan.se` är verifierad där. Nekade
  mail syns numera som "ej levererade" i adminportalen med Resends felmeddelande, i
  stället för att försvinna tyst.
- **Förmedlingarna fördelar efter kötid**, inte efter vem som anmäler sig först.
  Chansmätaren bygger på det. Tätare pollning ger därför inte bättre odds.
- Kötiden kan inte hämtas automatiskt; ingen av förmedlingarna har OAuth. Användaren
  anger sitt registreringsdatum själv under Konto, **per kö** (`UserQueue`), så att det
  finns kvar om man byter tillbaka.
- **"N före dig" får aldrig visa en felaktig siffra.** Den bygger på de tre längsta
  kötiderna som Bostadsförmedlingen visar på varje annons (`queueDates`, bara
  Stockholm). Den exakta placeringen visar de bara för den sökande själv, inloggad med
  BankID – den går inte att hämta. Därför:
  - Har alla tre längre kötid står det **"minst 3 före dig"** (`aheadIsMinimum()`),
    aldrig "3 före dig": det kan vara femtio.
  - Kötider äldre än `QUEUE_DATES_FRESH_MS` (6 h) visas inte alls, och kortet faller
    tillbaka på den historiska bedömningen. Rensningen sker **på servern**
    (`withFreshQueueDates()`), inte i webbläsaren, så att HTML och hydrering är överens.
  - Pollningen hämtar om dem var fjärde timme (`QUEUE_DATES_MAX_AGE_MS`), med marginal
    under sextimmarsgränsen. Sänks gränsen måste pollningen följa med.
  - Hämtningstiden står bredvid bedömningen (`QueueStamp`), i svensk tid
    (`formatStamp()` har fast tidszon – servern kör i UTC).
  - **Annonssidan hämtar dem direkt från förmedlingen** när en inloggad öppnar en
    Stockholmsannons vars kötider är äldre än tio minuter (`refreshQueueDates()`,
    `LiveChance`). Sidan ritas först med det som finns och byter när de färska kommer.
    Högst sex anrop i timmen per annons, hur många som än tittar; utloggade ger inga.
    Ett misslyckat anrop lämnar det gamla värdet kvar med sin tidsstämpel.
- **Chansmätaren betyder olika saker.** Stockholms kvartiler säger något om spridningen;
  Boplats Västs snitt gör det inte. Därför har snittläget egna formuleringar
  (`chance.avg.*`) utan påståenden om percentiler. Blanda inte ihop dem.
- Neons gratisnivå stänger av databasen vid inaktivitet. Första anropet efter en paus tar
  några sekunder. Det är väntat, inte ett fel.
- Repot ligger på det **privata** GitHub-kontot JohanWRutberg. Datorns `gh` och HTTPS är
  inloggade som ett jobbkonto, så push måste gå via SSH (`git@github.com:...`).
  SSH-konfigurationen väljer redan rätt nyckel under `~/Repon`.
