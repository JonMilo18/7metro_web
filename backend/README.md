# Entrenamenduak editatu eta bikoiztu

## Datu baserako sarbideen mugak

`20261205210000_database_access_limits.sql` migrazioak egungo ekoizpeneko
kontrolak osatzen ditu. `api-limits.ts` laguntzailea saioa egiaztatu ondoren eta
jardueraren datuak irakurri edo idatzi aurretik exekutatzen da, `sync` barne.
Erabiltzailea saio egiaztatutik dator; gailuz, ekintzaz edo IPz aldatzeak ez du
kontuaren muga bateratua saihesten. Muga guztiak minutu batekoak dira:

| Eragiketa | Eskaera kopurua erabiltzaileko |
| --- | ---: |
| Guztira, talde eta gailu guztiak batuta | 600 |
| Datuen orriak, gehienez 100 erregistro orriko | 480 |
| Ohiko irakurketak | 180 |
| Ohiko idazketak | 90 |
| Erabiltzaile bilaketak | 30 |
| Partekatzeak eta gonbidapenak, batera | 20 |
| Atariaren snapshotak, estatistika pertsonalak eta asteko argitalpena, batera | 20 |
| Mahaigaineko sinkronizazioak | 10 |
| Snapshot zahar osoak | 6 |
| Probako push jakinarazpenak | 3 |

Kontagailuak PostgreSQLn atomikoak dira; blokeatutako eskaerek ez dute
blokeoaren hasiera luzatzen. Kontagailuaren erroreak 503 ematen du; mugak 429
eta `Retry-After`. Ez dago erabiltzaileko datu zaharrak ezabatzerik edo
harpidetza komertzialen kopuru-mugarik. Hasierako kargak 23 taula eta lau
kontsulta paralelo erabiltzen ditu; horretarako tartea dago. Saioa hasteko eta
kontuko ekintza sentikorren aurreko 15 minutuko mugak ere mantentzen dira.
`20261205211500_auth_limit_short_circuit.sql` migrazioak muga gainditutako
saio-hasieren kontagailu berriak sortzea eragozten du: kontu blokeatu batek ez
du IP berri bakoitzeko erregistrorik sortzen, eta muga orokorrera iritsitakoan
ez dira erabiltzaile-izen berrien kontagailuak sortzen.

`20261205220000_registration_ip_limit.sql` migrazioak IP beretik aurreko 60
segundoetan gehienez bi kontu sortzea baimentzen du. Kontua sortzea eta IPko
kontagailua transakzio berean daude, IPko errenkada blokeatuta; eskaera paraleloek
ez dute hirugarren konturik sortzen. Lehendik dagoen erabiltzaile-izenak eta
gordetze-erroreek ez dute kontu sortuen tokirik gastatzen. Aurreko saiakeren
15 minutuko mugak ere mantentzen dira.

`registration-actions.ts`-k Supabase ostatuaren `CF-Connecting-IP` erabiltzen du,
IPv4/IPv6 formak normalizatuta; ez du bezeroak jarritako `X-Forwarded-For`
balioa ordezko gisa onartzen. IPa falta bada, 503 ematen du; mugara iristean,
429 eta 1–60 segundoko `Retry-After`. Datu basean IPen SHA-256 hashak bakarrik
gordetzen dira, eta egun bat baino zaharragoak egunero garbitzen dira. Hedatu
migrazioa lehenik eta `metro-api` ondoren; frontendak ez du aldaketarik behar.

`service_role` rolak 8 segundoko kontsulta-muga eta 3 segundoko blokeoen
itxarote-muga ditu. Taula nagusien `anon`/`authenticated` sarbide zuzenak
kentzen dira: webak APIko 7metro saioa erabiltzen du, eta backendaren baimenak
mantentzen dira. Token okerrak eta gehiegizko zerrendak SQL egin aurretik
baztertzen dira. Lehendik zeuden 2 MiBko JSON muga, 10 segundoko irakurketa
eta egitura-sakonera kontrolak bertsionatuta daude `request-security.ts`-n.

`offline.js`-k 429 jasotako entrenamenduak eta partidak ilaran mantentzen ditu;
`Retry-After` igaro ondoren automatikoki berriz saiatzen da. Ez ditu
erantzun horiek betiko gatazka gisa markatzen. `sw.js` bertsioa eguneratu behar
da frontendaren aldaketa horiek instalatutako PWAra heltzeko.

Aurkezpeneko D1 formularioak 5 mezu berri / 15 minutu / bisitari mantentzen
ditu. Gainera, datuak irakurri aurretik 60 eskaera / 15 minutu / bisitari eta
1.000 eskaera / 15 minutu / webgune muga ditu, berriz bidalitako UUIDak barne.
IPak hash gisa gordetzen dira. Garbiketa leiho bakoitzeko lehen eskaera
orokorrean egiten da, kontsulta bakoitzean taula eskaneatu gabe.

Hedatu SQL migrazioa transakzioan, gero `metro-api`, eta azkenik frontend-a.
`npm test` eta `cd aurkezpena; npm test` probek mugak eta baimenak egiaztatzen
dituzte. Ekoizpeneko saioen eta talde-baimenen moduluak sarrera bertsionatuarekin
batera mantendu behar dira; ez erabili `prepare-session-ratings.mjs` adabaki
historikoa backend osoa eguneratzeko.

## Entrenamenduen balorazioa

`20261204120000_session_ratings.sql` migrazioak `saioak` taulan irizpideak eta
puntuazioak gordetzen ditu. Gehienez 20 irizpide, bakoitza 120 karakterekoa eta
UUID egonkor batekin; puntuazioak 0,5etik 5era dira, izar erdiko pausoetan, eta baloratu gabeko irizpideek
ez dute puntuaziorik. Irizpideak kentzean edo izenez aldatzean haien puntuazioa
garbitzen da. Bikoizketek eta txantiloiek irizpideak kopiatzen dituzte, puntuaziorik gabe.
Irizpideak entrenamenduaren gordetze atomikoan, offline ilaran eta txantiloietan
sartzen dira. `pwa_rate_session` ekintzak taldekidetza eta aurreko balorazioa
egiaztatzen ditu: beste entrenatzaile baten aldaketa ez du isilean gainidazten.
Balorazioa entrenatzaileen datua da, eta ez du jokalarien erantzunik eskatzen.

APIaren sarrera ekoizpeneko kopiarekin bateratuta dago: `request-security.ts`,
`session-devices.ts` eta `team-security-actions.ts` ere repositorioan daude.
Balorazioaren migrazioa backend-a eta frontend-a hedatu aurretik aplikatu.

Webeko interfazea `session-ratings.js` da. Irizpideak entrenamenduaren formularioan
definitzen dira; «Aukerak → Baloratu» botoiak balorazioaren leihoa irekitzen du.
Izarraren ezkerreko erdiak izar erdia aukeratzen du, eta eskuinekoak izar osoa;
teklatuko geziek 0,5eko pausoak dituzte. «Gorde balorazioa» sakatzean gordetzen da.
`20261205230000_half_star_session_ratings.sql` migrazioa eta backendaren
balidazioa frontend-a baino lehen hedatu behar dira. Lehendik gordetako izar
osoak, baimenak eta aldaketa gatazkatsuen kontrolak mantentzen dira.
Balorazioaren gordetzeak konexioa behar du, eta sareko errorean
hautatutako izarrak pantailan mantentzen dira berriro saiatzeko.

## Taldeko datuen karga

Webak `team_snapshot_page` erabiltzen du, datuak orrika kargatzeko. Ekoizpeneko
RPCak erabiltzailearen talde-baimena, taulen zerrenda eta orrien tamaina egiaztatzen
ditu. `paginated-data.js` fitxategia HTMLan, service workerrean eta Pageseko
argitalpenean sartuta egon behar da. Snapshot zaharraren mugak ariketa asko dituzten
kontuen sarrera blokeatu dezake.

## Sinkronizazioaren eta autentifikazioaren segurtasuna

APIaren sarrera bertsionatua `metro-api.ts` da. Supabaseko
`functions/metro-api/index.ts` fitxategiak hau inportatzen du:
`import "../../../pwa/7metro_web/backend/metro-api.ts";`.
Horrela, segurtasun-egiaztapenak eta ekintzen bideratzea repositorio berean geratzen dira.

Aplikatu `migrations/20261201140000_secure_sync.sql` eta
`migrations/20261201141000_auth_rate_limits.sql`, eta hedatu `metro-api`.
`sync-actions.ts` moduluak erabiltzailea APIko saio egiaztatutik hartzen du.
`sync_authorized_rows` RPCak egungo taldekidetza, taldearen jabearen rola eta
aurreko zein helmugako loturak egiaztatzen ditu transakzio berean. Sortzailea
izateak ez du taldeko sarbidea ordezten. Taldeari lotutako erregistro bat ezin
da beste talde batera mugitu edo taldetik askatu sinkronizazio arruntaren bidez.
Editoreek ezin dituzte taldearen jabearen ezarpenak aldatu. Taldekidetzaren
ezabatzeek eta rol-aldaketek idazketa bukatu arte itxaroten dute.

Loginak 10 saiakera onartzen ditu kontuko 15 minutuan; erregistroak 5.
Sareko eta muga orokorreko kontagailu osagarriak ere badaude. Sareko goiburuak
aldatzeak ez du kontuko muga saihesten. Kontagailuak datu-basean atomikoki
eguneratzen dira, pasahitza egiaztatu aurretik. Blokeoak ez dira luzatzen
eskaera berriekin; 429 erantzunak `Retry-After` goiburua ematen du. Kontagailua
erabilgarri ez badago, APIak 503 ematen du, muga saltatu gabe. Erabiltzailearen
izenaren eta sarearen hashak gordetzen dira, pasahitzik gabe. RPC eta taula
berriak ez daude `anon` edo `authenticated` rolentzat erabilgarri.

## Konexiorik gabeko gordetzeak

Aplikatu `migrations/20261114160000_offline_operations.sql`, aurreko
`save_team_session` migrazioa instalatuta dagoela. `offline-actions.ts` laguntzailea
`metro-api`-n inportatzen da. Taldekidetza egiaztatu ondoren, `operation_id` duten
`pwa_create_session`, `pwa_update_session`, `pwa_duplicate_session` eta
`pwa_create_match` eskaerek `offlineOperation(payload, supabase, teamId, userId,
jsonResponse)` deitzen dute, aurreko emaitza berreskuratzeko.

Eragiketa berrietan, APIaren lehengo balidazioak exekutatzen dira. Sortzeko INSERTak
egin aurretik, laguntzaile berari azken argumentu gisa normalizatutako datuak
pasatzen zaizkio. Entrenamenduak `session` eta `details` erabiltzen ditu; partidak
`match`, `players`, `sanctions`, `shots` eta `events_saved`. `session-actions.ts`
moduluak eguneratze eta bikoizketetarako `source_id`, `expected`, `session` eta
`details` bidaltzen ditu. `operation_id` gabeko bezeroek lehengo bidea erabiltzen
dute. Backendaren aldaketa frontendaren aurretik hedatu behar da.

SQL transakzioak datu guztiak eta eragiketaren emaitza batera gordetzen ditu.
UUID bera duen saiakera batek lehen emaitza itzultzen du; datu desberdinekin
berrerabiltzen bada, gatazka ematen du. Beste gailu batek aldatutako entrenamenduek
aurreko snapshotaren egiaztapena mantentzen dute. RPCak `service_role` rolaren bidez
bakarrik deitu daitezke, eta erabiltzailearen eta taldearen identitatea APIak
autentifikatzen du. Gailuko zirriborroak eta bidalketak IndexedDBn gordetzen dira,
erabiltzailearen IDaren arabera bereizita. Sinkronizazioa aplikazioa irekita dagoenean
egiten da; itxita dagoenean zain gelditzen dira.

Kontua ezabatzeko, aplikatu `migrations/20261114110000_delete_account.sql` eta
berriro hedatu `metro-api`. `account-actions.ts` moduluak `account_delete_preview`
eta `account_delete` ekintzak autentifikatutako erabiltzailearen eta saioaren
hasharekin bidaltzen ditu `account_deletion_action` funtziora. Aurrebistak talde
bakoitzaren ondorioa erakusten du. Jabetza lehenengo gonbidatutako hartzaileari
pasatzen zaio, taldean sarbidea badu; gonbidapen historikorik ez badago,
taldekidetzaren data erabiltzen da. Beste kiderik gabeko taldeak ezabatzen dira.
Ezabatzeak oraingo pasahitza eta erabiltzaile-izena idatziz baieztatzea eskatzen
du. Taldekideak edo hartzailea aldatzen badira, aurrebista berrikustea eskatzen
da. Dena transakzio berean egiten da, `delete_team_owned` laguntzailea erabiliz.
Talde partekatuetako datuak eta beste erabiltzaileek gordetako ariketak mantendu
egiten dira; ezabatutako kontuaren egiletza-lotura kentzen da. Saio guztiak eta
kontuaren sarbideak ezabatzen dira, eta PWA saioa hasteko pantailara itzultzen da.

Kontuaren erabiltzaile-izena eta pasahitza `account-actions.ts` moduluak kudeatzen
ditu. `metro-api`-k `accountActions` zerrendako `account_get` eta `account_update`
ekintzak saio bidez autentifikatu ondoren `handleAccountAction(payload, supabase,
userId, request.headers.get("x-7metro-session") || "", jsonResponse)` funtziora
bidaltzen ditu. Lehenik aplikatu `migrations/20261114100000_account_credentials.sql`
eta gero hedatu `metro-api`. SQL funtzioak oraingo pasahitza eta saioaren jabetza
egiaztatzen ditu. Pasahitza aldatzean beste saioak ezabatzen ditu, uneko saioaren
iraungitzea mantenduz. Erabiltzailearen identifikatzailea eta lotutako datuak
mantentzen dira. Pasahitz berriek bcrypt-en 72 byteko muga betetzen dute.

`session-references.ts` moduluak taldeko entrenamenduetan lotutako ariketak
kargatzen ditu `tables.saio_reference_ariketak` eremuan, beste entrenatzaile batek
sortutakoak barne. `metro-api`-ko `team_snapshot` eta `pwa_snapshot` ekintzek,
taldekidetasuna egiaztatu eta seme-taulak kargatu ondoren, hau exekutatzen dute:

```ts
const referenceError = await addSessionExerciseReferences(tables,
  ids => allForIds(supabase, "ariketak", "id_ariketa", ids));
if (referenceError) return jsonResponse(500, { error: referenceError });
```

Inportatu `addSessionExerciseReferences` `../../../pwa/7metro_web/backend/session-references.ts`
bidetik. Ondorengo `childParents.saio_xehetasuna` iragazkiak `id_saio` bakarrik
egiaztatzen du, moduluak ariketen erreferentziak jada egiaztatu dituelako.
PWAk erreferentzia horiek entrenamenduen izenak, arbelak eta animazioak ikusteko
erabiltzen ditu.

Jokalarien estatistikak `migrations/20261113140000_player_statistics.sql` eta
`player-statistics-actions.ts` fitxategietan daude. `metro-api`-k
`playerStatisticsActions` ekintzak autentifikatu ondoren
`handlePlayerStatisticsAction(payload, supabase, userId, jsonResponse)` funtziora
bidaltzen ditu. Taldeko baimena hasieran desaktibatuta dago; taldekide diren
entrenatzaileek alda dezakete. Jokalariaren lotura eta baimena eskaera bakoitzean
egiaztatzen dira. Kalkuluak entrenatzailearen `insights-data.js` eredu bera
erabiltzen du zerbitzarian. APIak norberaren laburpena eta historiako eremu
zehatzak bakarrik itzultzen ditu; RPCaren kalkulu-sarrera gordinak `service_role`
rolarentzat dira. Lehenik migrazioa aplikatu, gero `metro-api` hedatu, eta azkenik
PWA argitaratu.

Sarrera-ontzia eta deialdien oroigarriak
`migrations/20261113130000_notification_inbox_reminders.sql` migrazioan daude.
`metro-api`-k `inboxActions` saioa egiaztatu ondoren `handleInboxAction` funtziora
bidaltzen ditu. `notification_inbox`-ek push gailuen harpidetzatik bereizita
gordetzen ditu jakinarazpenak eta irakurketa-egoera. Migrazioa aplikatu eta
`metro-api` eta `metro-push` hedatu ondoren, `reminder-scheduler.sql` exekutatu
bost minutuko cron lana aktibatzeko. Ordutegi lokalak Europe/Madrid eremuan
interpretatzen dira. Bidalketa bakoitza erabiltzaile, ekitaldi, data eta tartearen
arabera deduplikatzen da. Ilaratik bidali aurretik erantzuna eta baimenak berriro
egiaztatzen dira.

Asteko ordutegia `weekly-training-actions.ts` eta
`migrations/20261113120000_weekly_training_schedule.sql` fitxategiek kudeatzen dute.
`metro-api`-k `weeklyTrainingActions` ekintzak saioa balioztatu ondoren
`handleWeeklyTrainingAction(payload, supabase, userId, jsonResponse)` funtziora
bidaltzen ditu. SQL funtzioak taldekidetasuna egiaztatzen du eta asteko saioak
transakzio berean sortzen ditu. Argitalpen-erregistroak errepikatutako eskaerak
eta gero data aldatu zaien entrenamenduak ez bikoizteko erabiltzen dira.
Lehenik migrazioa aplikatu, gero `metro-api` hedatu eta azkenik PWA argitaratu.

`login-actions.ts` modulua `metro-api`-ko kredentzial bidezko sarreran deitzen da,
`login(payload, supabase, jsonResponse)` erabiliz. `p_keep_signed_in: true`
aukerak `api_sessions.expires_at` eremuan PostgreSQLko `Infinity` gordetzen du.
Bestela, saioak 12 ordu irauten du. Saioaren egiaztapenek eta push garbiketak
iraungitze-konparazio bera erabiltzen dute. Ez du migraziorik behar.

`match-actions.ts` moduluak `pwa_update_match` ekintza kudeatzen du.
`metro-api`-k `updateMatch(payload, supabase, teamId, jsonResponse)` deitzen du,
saioa eta taldekidetasuna egiaztatu ondoren. Emaitzaz eta estatistikez gain,
`lekua` eremuan `Etxean` edo `Kanpoan` gordetzen du. Eremua bidaltzen ez duten
bertsio zaharrek lehengo tokia mantentzen dute. `metro-api` ere hedatu behar da;
ez du datu-baseko migraziorik behar.

`session-actions.ts` moduluak `pwa_get_session`, `pwa_update_session`,
`pwa_duplicate_session` eta `pwa_delete_session` ekintzak kudeatzen ditu. Ez da PWAren fitxategi publikoetan
argitaratzen; Supabaseko `metro-api` funtzioan erabiltzen da.

Proiektu nagusiko `supabase/functions/metro-api/index.ts` fitxategiak modulua
inportatzen du `../../../pwa/7metro_web/backend/session-actions.ts` bidetik.
Lau ekintzak `teamActions` eta `pwaActions` zerrendetan egon behar dira.
Autentifikazioa eta taldekidetasuna egiaztatu ondoren:

```ts
if (["pwa_get_session", "pwa_update_session", "pwa_duplicate_session", "pwa_delete_session"].includes(String(payload.action))) {
  return await handleSessionAction(payload, supabase, teamId, userId, jsonResponse);
}
```

Aplikatu `migrations/20261112_training_editing.sql` backend berria argitaratu
aurretik. `save_team_session` funtzioa `service_role` rolak bakarrik exekuta dezake;
baimenak berriro egiaztatzen ditu, eta saioa eta xehetasunak transakzio berean
gordetzen ditu. Aurreko argazkiarekin alderatzen du, beste gailuko aldaketak
oharkabean gainidaztea eragozteko.

Editatzeak saioaren identifikatzailea, jabea, aurreikusitako RPEa, asistentzia eta
plangintza-loturak mantentzen ditu. Bikoizteak saio berria sortzen du, asistentzia
eta plangintza-loturak kopiatu gabe. Ariketen ordena, tarteak, oharrak eta
`paraleloa` balioak mantentzen dira.

Probak: Node.js 24 edo berriagoa erabiliz, `npm ci` eta `npm test`.
PostgreSQL motor lokala erabiltzen dute (PGlite), benetako datuak ukitu gabe.
Editatzea, bikoiztea, baimenak, aldaketa gatazkatsuak eta gordetze-erroreen
aurreko transakzio osoaren leheneratzea egiaztatzen dituzte.

`report-actions.ts` moduluak `pwa_update_match_notes` ekintza gehitzen du.
`metro-api`-k modulu horretako `saveMatchReportNotes` funtzioa deitzen du,
autentifikazioa eta taldekidetasuna egiaztatu ondoren. `partidak.partida_analisia`
eremua bakarrik eguneratzen du; aurreko balioarekin alderatzen du beste gailuko
oharrak ustekabean gainidaztea eragozteko. Ez du beste migraziorik behar.


`friend-search.ts` moduluak `friends_search` ekintza eskaintzen du.
`metro-api`-ko `socialActions` multzoan erregistratuta dago eta, saioa
balioztatu ondoren, `searchFriendUsers(payload, supabase, userId, jsonResponse)`
deitzen du. `query` testuaren arabera gehienez zortzi erabiltzaile-izen itzultzen
ditu; norberaren kontua baztertzen du eta ez du kontaktu-daturik itzultzen.
Ez du datu-baseko migraziorik behar. Webeko argitalpenaz gain, `metro-api`
funtzioa ere hedatu behar da: `npx supabase functions deploy metro-api`.


`player-actions.ts` moduluak `pwa_update_player` ekintza eskaintzen du.
`metro-api`-ko `teamActions` eta `pwaActions` multzoetan erregistratuta dago;
saioa eta taldekidetasuna egiaztatuta, `updatePlayer(payload, supabase, teamId,
jsonResponse)` deitzen du. Jokalariaren identifikatzailea eta taldea erabiliz
editagarriak diren eremuak bakarrik eguneratzen ditu, jabea eta estatistiken
loturak aldatu gabe. `expected` aurreko datuekin alderatzen du aldaketa
gatazkatsuak saihesteko. Ez du migraziorik behar; `metro-api` ere hedatu behar da.

Jokalarien aplikazioa: `portal-actions.ts` eta
`migrations/20261112120000_player_portal.sql`. Lehenik SQL migrazioa aplikatu,
eta ondoren `migrations/20261112130000_preserve_callup_responses.sql`,
deialdia editatzean bertan jarraitzen duten jokalarien erantzunak mantentzeko.
Ondoren `metro-api` hedatu eta azkenik webeko bertsioa argitaratu.
`metro-api`-k `portalActions` multzoko ekintzak saioa balioztatu ondoren
`handlePortalAction` funtziora bidaltzen ditu, benetako erabiltzaile-IDarekin.
`player_portal_action` RPCak baimenak eta idazketak transakzio berean ebazten ditu.
Taula berriek RLS dute, eta RPCa service_role rolak bakarrik exekuta dezake.
Jokalarien loturak ez dira `team_memberships` taulan sartzen. Jokalariaren
erantzunak eta benetako asistentzia bereizita gordetzen dira. Snapshotak baimendutako
eremuak bakarrik itzultzen ditu; ez ditu kontaktuak edo entrenatzailearen ohar
pribatuak ematen. Funtzionamendua: [JOKALARIAK.md](../JOKALARIAK.md).

## Web Push

1. Aplikatu `migrations/20261112140000_web_push.sql`.
2. Sortu VAPID gako-pare bat behin bakarrik, `web-push` 4.0.0 paketeko
   `generateVAPIDKeys` erabiliz. Supabaseko sekretuak: `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (aplikazioaren HTTPS helbidea) eta
   `PUSH_WORKER_TOKEN` (ausazko 32 byte). Ez gorde gako pribatuak biltegian.
3. Gorde `PUSH_WORKER_TOKEN` bera Supabase Vault-en,
   `7metro_push_worker_token` izenarekin.
4. `supabase/functions/metro-push/index.ts` fitxak biltegi honetako
   `backend/push-entry.ts` inportatu behar du. Hedatu
   `npx supabase functions deploy metro-push --no-verify-jwt` erabiliz.
   Funtzioak bere autentifikazioa du: sinatutako erabilera bakarreko esnatzeak
   eta administrazio-probetarako sekretua. `?health=1` probak sinadura eta
   zifratzea egiaztatzen ditu, mezurik bidali gabe.
5. `metro-api`-k `pushActions` multzoko eskaerak `getSessionUserId` ondoren
   `handlePushAction`-era bidaltzen ditu, egiaztatutako erabiltzailearekin eta
   saio-tokenarekin. Hedatu `metro-api` ere.
6. Exekutatu `push-scheduler.sql`. pg_net-ek commit ondoren esnatzen du workerra;
   pg_cron-ek minutuero berriz saiatzen du, bidalketarik zain badago.

Taulako triggerrek sortzen dituzte jakinarazpenak, webeko nahiz mahaigaineko
aldaketetarako. Gailu bakoitzeko lehentasunak, saio balioduna eta dagokion taldeko
sarbidea bidali aurretik egiaztatzen dira. Saioa ezabatzean harpidetza kentzen da.
Harpidetzak, gailu-gakoak, jakinarazpenak eta entregak RLS bidez babestuta daude;
workerreko RPCak service_role rolak bakarrik exekuta ditzake.

pg_net-en HTTP ilarak ez du sekretu berrerabilgarririk gordetzen: Vault-eko
gakoarekin sinatutako bi minutuko nonce bat darabil, behin bakarrik onartzen dena.
Gailuko workerreko IndexedDB kontu-loturak beste kontu baterako mezua erakustea
eragozten du. Harpidetza-helbideak push hornitzaile ezagunetara mugatzen dira;
workerrek ez dituzte HTTP birbideratzeak jarraitzen.

Entregak bi minutuko lease batekin hartzen dira, lau bidalketa paralelo gehienez.
Aldi baterako erroreak gehienez bost aldiz berriz saiatzen dira; 404/410 erroreek
harpidetza iraungia kentzen dute. Jakinarazpenak ez dira 24 ordutik aurrera berriz
bidaltzen; providerreko TTL ordu batekoa da. Zazpi eguneko garbiketa dago.
Probak: `npm test` (PostgreSQL ilara, baimenak, erreplay babesa eta benetako Web
Push zifratze/deszifratzea). Erabilera: [JAKINARAZPENAK.md](../JAKINARAZPENAK.md).

Entrenamenduak ezabatzeko, aplikatu `migrations/20261113160000_delete_training.sql`.
`delete_team_session` funtzioak taldekidetasuna egiaztatzen du eta entrenamendua,
bertaratze-datuak, ariketen loturak eta deialdiaren erantzunak transakzio berean ezabatzen ditu.


Deialdiaren erantzunak benetako asistentziara kopiatzeko, aplikatu
`migrations/20261119100000_callup_attendance.sql`.
`portal_apply_attendance` ekintzak lotutako jokalarien `yes`/`no` erantzunak
transakzio bakarrean kopiatzen ditu. Aurretik gordetako asistentzia eta
berandutzeak mantentzen dira; `maybe` eta erantzun gabeak ez dira gordetzen.

Kategoriak bateratzeko, aplikatu `migrations/20261119120000_canonical_categories.sql`
eta hedatu `metro-api` frontendaren aurretik. Izenaren gako normalizatuak UNIQUE
muga du: maiuskulak, azentuak eta zuriune errepikatuak ez dira kategoria berriak.
Migrazioak lotura zaharrak, lehen kategoriaren IDa eta testuzko kategoriak
many-to-many taulara bateratzen ditu; ezabatutako IDen aliasak mantentzen ditu.
Aurretik kategoriak, loturak eta ariketen kategoria-eremuak kopiatu behar dira.

`metro-api` integrazioa:
- Inportatu `reconcileCategorySync` `category-actions.ts` modulutik. `syncRows`-en,
  input balidatu ondoren eta edozein upsert egin aurretik, ordezkatu `tables`
  `await reconcileCategorySync(supabase,tables)` emaitzarekin. Errorea bezeroari
  itzuli. Honek katalogoa izenez ebazten du eta tokiko IDak berridazten ditu.
- `pwa_create_category`: `resolve_category_names({p_names:[name],p_create:true})`;
  lehendik dagoen kategoriak ID bera itzultzen du.
- `pwa_create_exercise`: lehengo izen/kopuru/arbela balidazioen ondoren,
  `create_categorized_exercise({p_user_id:userId,p_team_id:teamId,p_names:categoryNames,
  p_data:{izena,deskribapena,jokalari_kopurua,arbela_datuak,bideo_url}})`.
  Emaitzaren `id_ariketa` erabili. Ariketa eta loturak transakzio berean sortzen dira.
- `pwa_delete_category`: `detach_user_category({p_user_id:userId,p_team_id:teamId,
  p_name:name})`; erabiltzailearen ariketetatik soilik kentzen du, katalogoa mantenduz.
- Snapshoten katalogoak `id_kategoria,izena` proiektatzen ditu. Ariketak lehenengo
  jabetza edo partekatze-baimenaren arabera kargatzen dira eta gero soilik haien
  IDen kategoria-loturak. Taldeko entrenamenduen erreferentziek ere baimendutako
  `saio_reference_ariketak` IDen loturak kargatzen dituzte. `my_exercises`-ek
  `id_kategoria,kategoria` bateragarritasun-eremuak ere itzultzen ditu.

Kategoria bateko kide izateak ez du ariketa pribaturik irakurtzeko baimenik ematen.
RPCak `service_role` rolarentzat bakarrik daude; identitatea APIko saiotik dator.

Kategorien zerrenda pertsonalak: aplikatu
`migrations/20261123120000_personal_categories.sql`. Kategoria bakoitzaren ID
kanonikoa mantentzen da; `user_categories` taulak erabiltzailearen zerrenda
bereizten du. Egile historikorik ez zegoenez, aurreko kategoriak norberaren
ariketen loturetatik bakarrik berreskuratzen dira, `origin='legacy'` markarekin.
Kategoria esplizituki sortzeak `origin='created'` ezartzen du.

APIan, snapshotaren `kategoriak` taula `user_category_catalog({p_user_id:userId})`
RPCtik dator; ez kargatu katalogo globala. `pwa_create_category` ekintzak
`resolve_user_category_names({p_user_id:userId,p_names:[name],p_register:true})`
erabiltzen du. `reconcileCategorySync(supabase,tables,userId)` deitu: mahaigaineko
katalogo zahar osoa ez da erabiltzailearen zerrendara gehitzen. Ariketen loturek
erabilitako kategoriak egilearen zerrendan erregistratzen dituzte.
`detach_user_category`-k norberaren loturak eta zerrendako sarrera kentzen ditu.

Entrenamenduen txantiloiak: aplikatu `migrations/20261119200000_session_templates.sql`
eta hedatu `metro-api` frontendaren aurretik. Inportatu `sessionTemplateActions`
eta `handleSessionTemplateAction` `session-template-actions.ts` modulutik. Gehitu
ekintzen multzoa autentifikatutako ekintzen zerrendara. Saioa egiaztatu ondoren,
`session_template_list/get/save/delete` eta `template_id` duten `pwa_create_session`
eskaerak `handleSessionTemplateAction(payload,supabase,userId,jsonResponse)` bidez
kudeatzen dira, `pwa_create_session` ohiko adarra baino lehen.

Txantiloiak taldeko langileen artean partekatzen dira; ariketak jabetzaren,
gordetako partekatze baten edo taldeko entrenamendu/txantiloi baten arabera
baimentzen dira. Lotutako ariketak ezin dira ezabatu txantiloiak erabiltzen dituen
bitartean; kontua ezabatzeak bizirik jarraitzen duten taldeen txantiloietako
ariketak egilerik gabe mantentzen ditu. Migrazioak kontua ezabatzeko funtzioaren
aurreko definizioa egiaztatzen du egokitzapena aplikatu aurretik.

Txantiloiak datarik, mikroziklorik, deialdirik eta asistentziarik gabe gordetzen dira.
Edukia ez da aldatzen hartatik sortutako entrenamendua editatzean. Sortze berriak
`offline_operations` erregistroa erabiltzen du, `operation_id` bera duen saiakera
errepikatuak entrenamendua bikoiztu ez dezan. UIko txantiloia gordetzeko UUIDak
ere saiakera berdinak bateratzen ditu; txantiloia ezabatzeak entrenamenduak mantentzen ditu.

Ariketak editatzeko, aplikatu `migrations/20261124120000_edit_exercises.sql` eta
hedatu `metro-api`. Inportatu `exerciseEditActions` eta `handleExerciseEdit`
`exercise-actions.ts` modulutik; gehitu multzoa autentifikatutako ekintzen
zerrendara. Saioa egiaztatu ondoren, `pwa_get_exercise` eta `pwa_update_exercise`
eskaerak `handleExerciseEdit(payload,supabase,userId,jsonResponse)` bidez kudeatzen
dira. SQLak taldekidetza eta ariketaren jabetza egiaztatzen ditu. `get` ekintzak
ariketa, kategoriak eta snapshot osoa itzultzen ditu; `update` ekintzak snapshota
berdina dela egiaztatu eta eremu editagarriak eta kategoriak transakzio berean
eguneratzen ditu. Gatazkek `PT409` itzultzen dute. IDa, egilea, sortze-data eta
bestelako metadatuak mantentzen dira, baita entrenamendu eta txantiloien loturak ere.
Arbela ukitu gabeko aldaketek jatorrizko `arbela_datuak` testua zehatz gordetzen dute.

Aldi bereko ariketak `saio_xehetasuna.paraleloa=1` bidez gordetzen dira: ariketa
aurrekoaren aldi bereko blokera lotzen da. `training-time.js` moduluak blokeak
osatu eta bakoitzaren iraupenik handiena zenbatzen du. Tarte-bereizleek eta
`taldea` aldaketek bloke berria hasten dute. Editoreak lehen ariketaren eta
tarte bakoitzeko lehen ariketaren lotura baliogabeak kentzen ditu. Ariketa bat
mugitzean, ez da automatikoki beste bloke batera lotzen.

Aplikatu `migrations/20261125120000_parallel_training_time.sql` frontendaren
aurretik: `session_elapsed_minutes` funtzioak kalkulu bera egiten du SQLan, eta
txantiloien zerrendako iraupena egokitzen da. Gordetako ariketak eta minutuen
balioak ez dira migrazioan aldatzen. Sortu/editatu/bikoiztu/offline/txantiloi
bideek lehendik gordetzen zuten `paraleloa` eremua mantentzen dute.
