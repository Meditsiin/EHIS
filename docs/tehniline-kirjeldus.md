# EHIS – tehniline kirjeldus

Dokument kirjeldab EHIS-e (Estonian Health Information System) e-tervisekaardi demo ehitust, paigaldust, seadistust ja hooldust. Andmebaasi tabelid on kirjeldatud eraldi dokumendis „Andmebaasi kirjeldus“ (`docs/ehr-database.md`), versioonide muudatused failis `CHANGELOG.md`.

**Kõigis keskkondades tohib praegu kasutada ainult väljamõeldud andmeid.** See kehtib ka eeltoodangus ja toodangus. Päris patsientide andmeid ei tohi kasutada ka pärast tunnuste asendamist või eemaldamist.

EHIS-t valmistatakse ette võimalikuks kliiniliseks kasutuseks. Enne päris patsiendiandmete töötlemist peab sõltumatu väline ekspert hindama kavandatava paigalduse turvalisust. Kasutuselevõttu takistavad puudused tuleb kõrvaldada ja vastutavatelt õigusosakondadelt tuleb saada kirjalik heakskiit. Otsus ja lubatud kasutusala tuleb dokumenteerida [turvapoliitika](security.md#1-policy) järgi. Keskkonna valimine ei anna luba pärisandmeid kasutada.

Sõltumatu hindaja peab enne kliinilist kasutuselevõttu kinnitama, et [ühe haigla turvaintsidendi mõju jääb piiratuks](security.md#single-hospital-compromise-containment). Kui üks haigla kaotab kontrolli oma süsteemide üle, peavad teised haiglad saama peatada temaga andmevahetuse, säilitada kontrolli oma süsteemide üle, kaitsta kohalike ravikannete terviklust ja jätkata patsientide ravi. Kui mõni nõutav tulemus on tõendamata, ei ole kliiniline kasutamine lubatud.

## Komponendid

| Komponent | Failid | Ülesanne |
|---|---|---|
| Veebiserver | `scripts/serve.mjs` | Node.js HTTP-server: jagab staatilisi faile ja suunab `/api/ehr/` päringud API-le |
| API | `server/ehr-api.mjs` ja `server/ehr-*.mjs` | Sisselogimine ja seansid, õiguste kontroll, kõik muudatused, auditilogi, andmebaas |
| Talitlus | `server/ehr-ops.mjs`, `server/ehr-reports.mjs` | Seire ja mõõdikud, varundus, arhiveerimine, säilitamine, teavitused, raportid, otsing |
| Kasutajaliides | `ehr/*.js`, `ehr/*.css` | Brauseris töötav JavaScript ilma raamistiketa; eesti ja inglise keel (`ehr/locales-*.js`) |
| Andmebaas | `EHR_POSTGRES_URL` | PostgreSQL 17, draiver `pg` |
| Skriptid | `scripts/ehr-*.mjs`, `scripts/docs-pdf.mjs` | Varundus, testkoopia, koormustest, andmete genereerimine, dokumentide PDF |

Rakenduse põhifunktsioonid kasutavad Node.js-i standardteeke. Anthropicu API kasutamiseks on vaja valikulist paketti `@anthropic-ai/sdk`. Playwright on vajalik brauseritestide ja PDF-i loomise jaoks.

## Nõuded platvormile

- Node.js 22.13 või uuem ja PostgreSQL 17. Käivita kohalik server käsuga `npm run postgres:start` või määra `EHR_POSTGRES_URL`.
- Serveri operatsioonisüsteem: Windows Server 2025 või 2022, Windows 11, Ubuntu Server 24.04 või 22.04 LTS. Automaatteste on käivitatud Windowsis.
- Brauser: Microsoft Edge, Google Chrome või muu Chromiumi-põhine brauser; brauseriteste käivitatakse Microsoft Edge'iga.
- Ressursid demo jaoks: 1 protsessorituum, 512 MB mälu, 1 GB kettaruumi koos varukoopiatega. Koormustesti tulemused on vaates **Süsteem → Jõudlus**.

## Käivitamine ja seadistus

Lähtekood asub hoidlas [Meditsiin/EHIS](https://github.com/Meditsiin/EHIS). Esmaseks paigalduseks klooni hoidla, ava selle kaust ja paigalda arendustööriistad:

```sh
git clone https://github.com/Meditsiin/EHIS.git
cd EHIS
npm ci
npm run dev
```

Ava `http://127.0.0.1:4173/`. Patsiendiportaal asub aadressil `/portal/`. Windowsis saab serveri käivitada ka skriptiga `./Start-Local.ps1`. Seadistus käib keskkonnamuutujatega:

| Muutuja | Vaikimisi | Tähendus |
|---|---|---|
| `PORT` või `--port` | 4173 | Serveri port |
| `EHR_DB_PATH` | `.local-data/ehr` | Võtmefailide eesliide ja skeemi valik |
| `EHR_ENVIRONMENT` | `development` | Keskkond: `development`, `test`, `preproduction`, `demo` või `production` |
| `EHR_EXCHANGE_HOLD` | välja lülitatud | Väärtusega `1` peatab server käivitamisel haiglatevahelise andmevahetuse. Kontrolli taastamisel kehtivaid piiranguid ja taaskäivita server ilma selle sätteta alles pärast käituse eest vastutava isiku luba. |
| `EHR_BACKUP_DIR` | andmebaasi kõrval kaust `backups` | Varukoopiate kaust; toodangus eraldi kettal |
| `EHR_METRICS_TOKEN` | puudub | Võti, millega seiresüsteem saab lugeda `/api/ehr/metrics` ilma sisselogimiseta |
| `EHR_LOAD_REPORT` | `.local-data/ehr-load-report.json` | Koormustesti aruanne, mida näitab vaade **Jõudlus** |
| `EHR_CLAUDE_PATH` | VS Code'i Claude Code'i laienduse programm, siis `claude` | Programm `claude` tehisintellekti teenusele „Claude Code serveris (testimiseks)“ |
| `EHR_CODEX_PATH` | VS Code’i OpenAI laienduse programm, seejärel `codex` | Teenuse „Codex serveris (testimiseks)“ käivitusfaili asukoht |
| `ANTHROPIC_API_KEY` | puudub | Anthropicu API-võti, kui administraator pole seadetes võtit salvestanud |
| `OPENAI_API_KEY` | puudub | OpenAI API-võti (tekst ja dikteerimine), kui administraator pole seadetes võtit salvestanud |
| `EHR_OPENAI_ADMIN_KEY` | puudub | Valikuline OpenAI organisatsiooni Admin API võti kulude ja limiidi lugemiseks. Hoia seda ainult serveris. Ära sisesta seda rakenduse API-võtme väljale. |
| `EHR_OPENAI_PROJECT_ID`, `EHR_OPENAI_KEY_ID` | puuduvad | OpenAI projekti ID ja EHIS-es kasutatava API-võtme ID kuluaruande jaoks. Võtme ID erineb salajasest võtmest. Võtme vahetamisel uuenda ka ID-d. |
| `EHR_AI_MODEL` | Claude Opus 5.5 või odavaim OpenAI mudel | Tehisintellekti mudel demokeskkonnas. Seal ei saa seadeid muuta, seetõttu lülitab keskkonnamuutujas antud API-võti selle teenuse sisse; kui antud on mõlemad võtmed, kirjutab teksti Anthropic ja OpenAI ainult dikteerib. Mujal lülitab teenuse sisse administraator ja see jääb auditilogisse. |
| `EHR_DEMO_PASSWORD` | `ehr-demo` | Demokontode ühine parool (vähemalt 8 märki). Määra see avalikus demos: vaikimisi parool on avalik. |
| `HOST` | `127.0.0.1` | Kuulatav aadress; majutusplatvormi TLS-proksi taga `0.0.0.0` |
| `EHR_ALLOWED_HOSTS` | puudub | Avalikud hostinimed, mille kaudu API vastab (pöördproksi taga) |
| `EHR_TRUSTED_PROXIES` | puudub | Usaldatud pöördprokside aadressid või vahemikud (näiteks `10.0.0.0/8`). Ilma selleta jagavad kõik proksi taga olevad külastajad üht aadressi ja ühe külastaja valed paroolid lukustavad sisselogimise kõigile. |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI API aadress; testides asendusserver |

**Tehisintellekti abiline** (`server/ehr-ai.mjs`) koostab haigusloo kokkuvõtte, vormistab kande valitud dokumendiliigi pealkirjade alla (ka dikteeritud teksti) ja soovitab puuduvaid diagnoose. Administraator valib **Asutuse seadetes** teenuse ja mudeli. Claude Code ja Anthropicu API pakuvad Claude’i mudeleid, Codex ja OpenAI API GPT mudeleid. Teenuse muutmisel säilib sobiv mudel. Kui see ei sobi, salvestatakse teenusega koos loendi odavaim mudel.

**API kulud** kuvatakse administraatorile tehisintellekti abilise seadetes võtme ja kalendrikuu kaupa (UTC). Tavavõtmega hindab EHIS kulu alates jälgimise algusest enda päringute kasutusandmete ja tavahindade põhjal. Puudulike andmetega päringute arv kuvatakse eraldi. OpenAI kuueelarve algväärtus on 20 USA dollarit. Administraator saab kummagi võtme võrdluseelarvet muuta. See ei muuda teenusepakkuja limiiti ega blokeeri päringuid.

OpenAI tegeliku kulu kuvamiseks määra serveris kõik kolm ülal kirjeldatud `EHR_OPENAI_*` muutujat ja taaskäivita server. Seadete avamisel ja värskendamisel kontrollib EHIS [võtme andmeid ja kuulimiiti](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/projects/subresources/api_keys/methods/retrieve) ning pärib [kulud võtme ID järgi](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs). Aruanne hõlmab sama võtme kasutust ka teistes rakendustes. Viimased kulud võivad lisanduda viivitusega. Kui andmeid ei saa kontrollida, kuvatakse hoiatus ja kohalik hinnang. Avalikus demokeskkonnas kuvab EHIS ainult kohalikku hinnangut.

**Mudelivalik** põhineb [EKI keelemudelite mõõdupuu](https://moodupuu.eki.ee/) kõigi seitsme testi koondhindel ja [OpenAI](https://developers.openai.com/api/docs/pricing) ning [Anthropicu](https://platform.claude.com/docs/en/about-claude/pricing) API tavahindadel 12.12.2026 seisuga. Loendis on odavamad mudelid eespool. Esimene hind kehtib miljoni sisendtokeni ja teine miljoni väljundtokeni kohta lühikese konteksti korral. Tellimuse kasutuspiirangud võivad erineda. EKI hindab eesti keele oskust. Kliinilist täpsust tuleb hinnata eraldi.

**Serveris testimine** on lubatud ainult keskkondades `development` ja `test`. Kasuta väljamõeldud andmeid, sest tekst saadetakse teenusepakkujale. Claude Code kasutab serveris sisse logitud Claude’i kontot. Codexi kasutamiseks käivita serveriprotsessi kasutajana `codex login` ja kontrolli olekut käsuga `codex login status`. Iga päring käivitab käsu `codex exec` ajutises kaustas kirjutuskaitstud liivakastis valikuga `--ephemeral`. Arutlustase sõltub vaikimisi ülesandest ja seda saab asutuse seadetes muuta. Mudelite saadavus sõltub kontost.

**Vestluse tööjuhised.** Server kasutab töörolli, õigusi, vaate nime ning valitud vormide ja kataloogide kirjeldusi. Asutuse seadetest kaasatakse ainult lubatud valikuid ja arvväärtusi. Abi otsing ei loe vormide vastuseid, mustandeid ega varasemaid versioone. Mudel saab küsida kuni kolme avaldatud tööjuhist nende loendinumbrite järgi. Server kontrollib enne teist mudelipäringut uuesti mudeli kasutusõigust ja kaasatud patsiendi andmete töötlemise luba. Mõlemad päringud logitakse ja võivad tekitada kulu. Kasutusjuhise küsimusele vastamisel ei pakuta andmeid muutvaid toiminguid.

**Dikteerimine** salvestab brauseris heli ja server saadab selle OpenAI API kõnemudelile (GPT Transcribe või GPT Live Transcribe); nupp **Dikteeri** on nähtav ainult siis, kui abiline on sisse lülitatud, kõnemudel valitud ja OpenAI API-võti olemas. Kui dikteeritud tekst on arsti ja patsiendi vestlus, koostab mudel sellest visiidi mustandi dokumendiliigi pealkirjade alla; see lisatakse alles siis, kui arst kinnitab, et patsient nõustus salvestamisega, muidu visatakse ära. **Reaalajas tõlge** jagab kõne pauside kohalt või 3,5 sekundi pikkuse katkematu kõne järel lühikesteks lõikudeks. Esmalt ilmub kõne tekst, seejärel tõlge arsti ja patsiendi keele vahel. Patsiendi keeleks saab valida vene, inglise või ukraina keele või lasta selle automaatselt tuvastada. OpenAI tekstimudeli puhul ilmub tõlge järk-järgult. Visiidi mustandisse jõuavad ainult lõpetatud lõigud kõnelemise järjekorras. Mustandi lisamiseks tuleb kinnitada patsiendi nõusolek. Heli ei salvestata. OpenAI API-le saadetakse päringud valikuga `store: false`. Anthropicu API vajab valikulist paketti `@anthropic-ai/sdk` (`npm install`). Kumbki API vajab oma API-võtit, mida hoitakse andmebaasis auditivõtmest tuletatud võtmega krüpteeritult ning mida rakendus enam ei näita. Enne mikrofoni avamist küsitakse nõusolekut. Server kontrollib patsiendi juurdepääsu ja salvestamise nõusolekut. Patsiendiga seotud päringud logitakse koos teenuse ja toiminguga. Vabatekst ja heli võivad isikut tuvastada. Toodangus ja eeltoodangus peab OpenAI aadress kasutama HTTPS-i. Vastused on mustandid: midagi ei salvestata ilma inimeseta.

Asutuse seaded, teavitusreeglid, säilitustähtajad, arhiveerimisreeglid ja varunduse ajakava salvestatakse andmebaasi ning neid muudab administraator rakenduses. Seadistuse saab eksportida ja importida JSON-failina (**Süsteem → Andmebaas**), ilma patsiendiandmeteta.

## API

Kõik päringud käivad aadressil `/api/ehr/…` ja kasutavad JSON-i. Seanss on HTTP-only küpsises. Iga muutus kontrollitakse serveris kasutaja rolli ja õiguste järgi ning kirjutatakse auditilogisse samas tehingus.

| Päring | Õigus | Tähendus |
|---|---|---|
| `GET /health` | avalik | Avalikult ainult töökorras olek, täpsemad andmed administraatorile |
| `GET /metrics` | administraator või `EHR_METRICS_TOKEN` | Mõõdikud Prometheuse tekstivormingus |
| `GET /workspace` | sisselogitud kasutaja | Kasutaja tööruumi andmed |
| `GET /ops/status` | administraator | Süsteemi olek, seansid, tööd, teavitused, varukoopiad |
| `POST /ops/backups`, `…/verify`, `…/restore` | administraator | Varundus, kontroll ja taastamine |
| `POST /ops/jobs/:id/run`, `pause`, `resume`, `cancel` | administraator | Taustatööde juhtimine |
| `POST /ops/sessions/:id/end` | administraator | Seansi lõpetamine |
| `GET /ops/docs`, `GET /ops/docs/:id` | sisselogitud kasutaja | Rakendusesisene dokumentatsioon |
| `POST /reports/run`, `POST /reports/evaluation` | sisselogitud kasutaja | Raportid ja ülevaated (ainult koondarvud) |
| `GET /search?q=` | arst, resident, administraator | Vabatekstiotsing dokumentatsioonist, auditeeritud |

Kliiniliste moodulite päringud (patsiendid, kanded, ravimid, tellimused, operatsioonid jt) on loetletud failis `ehr/README.md`.

## Andmete salvestamine

- Iga olem on rida PostgreSQL-i tabelis: võti ja JSON-veerg `data`, mille kehtivust kontrollib `CHECK(data IS JSON)`. Struktuur on kirjeldatud andmebaasi kirjelduses.
- Kliinilised koodid: RHK-10 diagnoosid, NCSP protseduurid, demo tervisekassa teenusekoodid, GS1 vöötkoodid.
- Kõik muudatused lähevad auditilogisse (`audit`) koos kasutaja, rolli ja ajaga. Haigusloo vaatamised lähevad juurdepääsulogisse (`chart_access`).
- PostgreSQL haldab vabatekstiotsingu GIN-indeksit `notes_full_text`.
- Haiglatevahelise andmejagamise esimese sammuna kirjutavad päästikud iga patsiendi kliiniliste ridade muudatuse tabelisse `sync_events`. Logi on räsiahelas ja selle viimane kirje on allkirjastatud haigla võtmega (`<andmebaas>.sync-key`). Administraator seob kaks EHIS-e paigaldust aadressi ja haigla tunnuse järgi. Arst saab avatud haigusloos küsida partnerhaiglatelt patsiendi andmeid, valides ligipääsu põhjuse; andmeid hoidev haigla kirjutab saaja ja põhjuse patsiendi ligipääsulogisse ning hilisemad muudatused tuuakse ajastatud tööga 30 päeva jooksul. Haiglatevahelised päringud on allkirjastatud haiglate võtmetega. Saadud andmed hoitakse kohalikest kannetest eraldi tabelis `remote_rows`. Vaates **Andmevahetus → Teiste haiglate andmed** näeb andmevahetuse õigusega kasutaja iga haigla kohta viimase kontrolli aega ja eraldamise olekut. Kasutaja saab vaadata kohalikke koopiaid kirjutuskaitstud kujul. Andmevahetuse peatamisel jäävad varem saadud koopiad kättesaadavaks kuni tellimuse lõpu või partneri eemaldamiseni. Lokaator (tabel `locator`) näitab, milline haigla millise patsiendi andmeid hoiab: iga haigla avaldab oma muudatuste logis patsiendi isikukoodi võtmega räsi (HMAC-SHA256, käsitsi seotud haiglate ühine võti `<andmebaas>.locator-key`) ja partnerid kopeerivad need kirjed. Andmeid küsitakse ainult neilt haiglatelt, mille lokaatorikirje patsiendile osutab. Partnerhaiglad on üksteise logide tunnistajad: iga haigla hoiab ja kaasallkirjastab partneri logi viimase allkirjastatud kirje, nii et ümber kirjutatud või lühendatud logi ja vanemast varukoopiast taastamine tulevad ilmsiks. Iga varukoopia krüpteeritakse (AES-256-GCM, võti `<andmebaas>.backup-key`) ja saadetakse kuni kahele partnerhaiglale, kes ei saa seda lugeda; administraator saab koopia tagasi tuua ja tavapärasel viisil taastada.
- Võrgustiku liikmed kinnitavad uue haigla liitumise, liikme eemaldamise ja allkirjastamisvõtme vahetamise häälteenamusega. Iga haigla kontrollib allkirjastatud liikmenimekirja ja saab lokaatori võtme krüpteeritult. Liikme eemaldamisel või võtme vahetamisel vahetub ka lokaatori võti. Haigla esindaja digiallkirja kontrollitakse väljaspool EHIS-t. Vt [liitumisjuhendit](hospital-membership.md).

## Turvalisus

- Server kuulab ainult aadressil 127.0.0.1. API keeldub päringutest, mille Host ei ole kohalik või mille Origin on teine.
- Andmebaasi failid ja punktiga algavad kaustad (`.local-data`, sh varukoopiad ja arhiiv) ei ole veebist kättesaadavad.
- Haldusfunktsioonid on ainult administraatoritele, kontroll on serveris.
- Piirangud: demo ei krüpteeri andmebaasi ega liiklust (HTTPS tuleb lisada pöördpuhverserveriga), ja kõik kasutajad on väljamõeldud.

## Talitlus ja seire

- **Töös olek**: `GET /api/ehr/health` tagastab `ok` või `failing`; seda saab kasutada koormusjaoturi või seiresüsteemi kontrollina.
- **Mõõdikud**: päringute arv, vead ja vastamisajad marsruudigruppide kaupa, varunduste arv, andmebaasi maht, seansid ja avatud teavitused (`GET /api/ehr/metrics`).
- **Teavitused**: server loob teavituse, kui serveri vigade arv ületab piiri, päring on aeglasem kui seatud piir, varundus ebaõnnestub või hilineb, andmebaasi kontroll ebaõnnestub või andmebaas taastatakse. Teavitused on vaates **Süsteem → Teavitused**; veebikonksu ja e-posti kanal on demos ainult märgitud, mitte saadetud.
- **Taustatööd**: varundus (vaikimisi kord tunnis), hooldus (säilitustähtajad ja arhiveerimine, kord päevas) ja seire (kord minutis). Administraator saab neid käivitada, peatada, jätkata ja katkestada.
- **Hooldusteade**: administraator saab panna kõigile kasutajatele nähtava teate (näiteks plaanitud uuendusest).

## Varundus ja taastamine

Kontrolli enne varundamist keskkonda, PostgreSQL-i andmebaasi, skeemi ja võtmefailide eesliidet (`EHR_DB_PATH`). Varukoopiate kausta määrab `EHR_BACKUP_DIR`.

Versiooni tagasipööramiseks säilita PostgreSQL-i varukoopia, `.log-heads` ja arhiivikaust `archive`. Kontrolli eraldi, et taastamiseks vajalikud võtmed on alles. Failipõhiste võtmete korral lisandub võtmefailide eesliitele vastavalt `.audit-key`, `.sync-key`, `.locator-key` või `.backup-key`. Välise võtmehoidla korral kontrolli õigete võtmeversioonide kättesaadavust. Täielik kord on [turvapoliitika 3. jaotises](security.md#3-change-release-and-incident-management).

- **Võrgus varundus**: server teeb varukoopia töö ajal (PostgreSQL-i kirjutuskaitstud tehing), kasutajad saavad samal ajal tööd jätkata. Iga krüpteeritud varukoopia kõrval on HMAC-iga kaitstud JSON-manifest, milles on faili SHA-256 räsi, terviklikkuse kontrolli tulemus ja tabelite ridade arv.
- **Ajakava**: vaikimisi kord tunnis, säilitusaeg 30 päeva; uusim varukoopia jääb alles alati. Kui varukoopia on vanem kui kaks intervalli, tekib kriitiline teavitus.
- **Käsurealt**: `npm run ops:backup` teeb varukoopia (sobib Veeami eel-skriptiks: Veeam varundab seejärel kausta `EHR_BACKUP_DIR`); `npm run ops:backup -- list`, `… verify <nimi>` ja `… restore <nimi>`.
- **Taastamine**: rakenduses **Süsteem → Varukoopiad → Taasta** või käsurealt. Enne taastamist kontrollitakse varukoopiat ja tehakse praegusest seisust turvakoopia. Taastamine toimub ühes tehingus: kui ridade arv ei vasta manifestile, ei muudeta midagi. Töötajate kehtivad seansid, kontod, õigused, rakenduse seaded, logid ja seireandmed jäävad alles. Patsiendiportaali seansid lõpetatakse.
- **Taaste-eesmärgid.** Väikese õppekeskkonna harjutuses on kavandatud lubatav andmekadu (RPO) kuni üks tund ja teenuse taastamise aeg (RTO) kuni neli tundi. Haigla peab iga teenuse piirid eraldi kokku leppima. Mõõda andmekao ajavahemikku viimase kinnitatud taastatud kande ja katkestuse alguse vahel ning loenda puuduvad kanded. Tunnine varundusintervall ei taga tunnist andmekao ülempiiri.
- **Taasteõppus.** Käsk `npm run --silent ops:rehearse-recovery` kasutab ajutist testkeskkonda ja väljamõeldud andmeid. `recoveryPointAgeMs` näitab aega valitud varunduse algusest katkestuseni. `recoveryMs` mõõdab kohaliku tehnilise katse kestust. Tegeliku teenuse taastamise tõendamiseks märgi eraldi tehnilise valmisoleku aeg ning aeg, mil kliiniline juht lubas kohalikku tööd jätkata. Arvesta katkestuse kestust selle algusest kuni mõlema tingimuse täitmiseni. Vt [taastejuhendit](disaster-recovery.md).
- **Avariist taastumine**: PostgreSQL kasutab taastamiseks tehingulogi. Vajadusel taasta viimane kontrollitud varukoopia.
- Automaattest (`tests/ehr-ops.test.mjs`) teeb varukoopia, muudab andmeid, taastab varukoopia ja võrdleb andmeid; ka rikutud varukoopiat proovitakse taastada ja see lükatakse tagasi.

## Arhiveerimine ja säilitamine

- Vaikimisi on kliiniliste andmete säilitustähtaeg 30 aastat. Hooldustöö ei kustuta haigusjuhte automaatselt. Tähtaja ületanud lõpetatud haigusjuhu kustutamiseks peab haigusloole juurdepääsuga administraator sisestama otsuse viite ja kinnitama tunnused. Kustutamiskeeld takistab ka andmebaasi taastamist. Taastamisel rakendatakse varasemad kustutamisotsused uuesti.
- Arhiveerimisreegel: RHK-10 koodi algus ja kuude arv pärast haigusjuhu sulgemist. Server kirjutab valitud haigusjuhud krüpteeritud failidesse `archive/<juhuslik nimi>.enc`. Haigusjuhud saavad arhiivimärke ja jäävad haigusloos loetavaks.
- Hooldustöö loendab säilitustähtaja ületanud lõpetatud haigusjuhud, et töötajad saaksid need üle vaadata. See eemaldab aegunud logikirjed, seansid ja teavitused. Tehisintellekti kokkuvõtteid säilitatakse üks ööpäev.
- **Lähtesta demo** on ainult demo funktsioon, mis taastab algandmed.

## Keskkonnad

| Keskkond | Otstarve | Ressursid | Lubatud andmevood |
|---|---|---|---|
| Arendus (`development`) | Arendajate töö | Arendaja tööjaam | Ainult genereeritud andmed |
| Test (`test`) | Testimine ja koolitus | 1 tuum, 512 MB, 1 GB | Ainult väljamõeldud juhtumid ja testseadistus |
| Demo (`demo`) | Ühine harjutuskeskkond | 1 tuum, 512 MB, 1 GB | Ainult demoandmed; lähtestub iga öö kell 02:00 Tallinna aja järgi |
| Eeltoodang (`preproduction`) | Uuenduse ja taastamise proov | Nagu toodang | Ainult väljamõeldud andmed ja neist tehtud varukoopiad |
| Toodang (`production`) | Kliinilise kasutuse ettevalmistus | Vt koormustest | Ainult väljamõeldud andmed. Varukoopiad eraldi kettale |

- Igal keskkonnal on oma andmebaasi fail ja port. Andmebaas jätab meelde keskkonna, milleks see loodi, ega avane teises keskkonnas.
- Toodangus ja eeltoodangus määrab esimese administraatori algparooli `EHR_ADMIN_PASSWORD` (vähemalt 12 märki). Demoga sisselogimine on keelatud. Usaldatud pöördprokside IP-aadressid või vahemikud määrab `EHR_TRUSTED_PROXIES`.
- Demokeskkonnas on sisselogimislehel kontode loend, kuid sisse saab ainult parooliga: ID-kaardi, Smart-ID ja Mobiil-ID asendused on keelatud ning leht ei näita ega täida ühist parooli.
- Uued kohalikud varukoopiad ja arhiivifailid krüpteeritakse võtmega `EHR_BACKUP_KEY`. Vanade varukoopiate ja arhiivide eelvaate annab `npm run ops:backup -- migrate-legacy`. Võtmega `--apply` teisendatakse kontrollitud failid. Tavakäivitus neid ei muuda. Andmebaas ja ajutised failid peavad asuma krüpteeritud kettal. Fail `.log-heads` säilitab logide kontrollimiseks ahelate viimased positsioonid.
- Kui keskkond ei ole toodang, näidatakse seda kasutajale ekraani allservas.
- **Demokeskkonnas** on kõik kasutajad ühised, seega ei saa seal muuta asutuse seadistusi, töötajate õigusi, rolle, katalooge, liideseid, demokella, tehisintellekti võtit, palatiplaane ega süsteemitööriistu (kõik `/admin/` ja `/ops/` muudatused); kasutajad ei saa muuta oma parooli. Kliiniline töö on vaba. Valed paroolid lukustavad ainult IP-aadressi, mitte kontot. Iga öö kell 02:00 Tallinna aja järgi taastab töö **Öine demo lähtestamine** algandmed.
- Demokeskkonna käivitamine: `EHR_ENVIRONMENT=demo EHR_DB_PATH=.local-data/ehr-demo node scripts/serve.mjs --port 4175`.
- Testkeskkonna käivitamine: `EHR_ENVIRONMENT=test EHR_DB_PATH=.local-data/ehr-test node scripts/serve.mjs --port 4174`.
- **Testkoopia**: `npm run ops:test-copy -- --from .local-data/ehr --to .local-data/ehr-test --patients DEMO-2048,DEMO-2051 --config`. Skript loob iga kord uued pseudonüümitud testjuhud. Tunnused asendatakse, kuupäevi nihutatakse ja vabatekst eemaldatakse. Kontaktid, isikut tõendavad dokumendid, manused ja teavitused jäävad välja. `--config` kopeerib vaid vaikekeele. Identiteeti säilitada ei saa. Skript keeldub kirjutamast toodangu andmebaasi.
- Haiglas tuleks keskkonnad eraldada ka võrgu tasemel (tulemüürid, võrgusegmendid, eraldi kasutajakontod).

## Uuendamine

1. Järgi [väljalaske kontrollnimekirja](security.md#3-change-release-and-incident-management). Pane hooldusteade (**Süsteem → Teavitused → Hooldusteade**) ja vali vähese kasutusega aeg.
2. Kontrolli keskkonda ja andmebaasi failiteed, peata server ning tee varukoopia (`npm run ops:backup`). Kontrolli seda käsuga `npm run ops:backup -- verify <nimi>`. Kui kontroll ebaõnnestub, katkesta uuendamine.
3. Säilita eelmise versiooni tunnus ja tagasipööramiseks vajalikud failid jaotise „Varundus ja taastamine“ järgi. Asenda rakenduse failid ja käivita server. Andmebaasi muudatused tehakse käivitamisel automaatselt.
4. Kontrolli `GET /api/ehr/health` ja auditilogis logide terviklust. Dokumenteeri tulemused ja eemalda hooldusteade pärast edukat kontrolli.

**Eelmisele versioonile naasmine.** Peata teenus, säilita ebaõnnestunud uuenduse seis ja taasta eelmise versiooni failid koos vastava andmebaasi, arhiivi ning võtmetega. Määra enne iga taastatava protsessi esimest käivitust `EHR_EXCHANGE_HOLD=1`. Kui eelmine versioon seda sätet ei toeta, hoia paigaldus võrgust lahus. Kontrolli vaates **Süsteem → Haiglate andmevahetus**, et andmevahetus on peatatud. Võrdle liikmesust, haiglate eraldamise otsuseid ja muid piiranguid sõltumatu kanali kaudu saadud kehtivate otsustega. Rakenda vahepealsed muudatused ja korda tööoleku ning tervikluse kontrolli. Dokumenteeri tehniline valmisolek ja kliinilise juhi luba kohalikku tööd jätkata eraldi. Alles pärast käituse eest vastutava isiku luba taaskäivita server ilma andmevahetuse peatamise sätteta. Kontrolli esimesi andmevahetuse tulemusi ja jätkuvalt kehtivaid piiranguid.

Kõrgkäideldavust ja katkestuseta uuendamist ei ole demos kontrollitud.

## Jõudlus

Parameetrid `--patients`, `--users` ja `--rounds` peavad olema positiivsed täisarvud. Valik `--no-browser` jätab brauserimõõtmised vahele. Kui toimingu kohta ei ole ühtegi mõõtmist, näitab aruanne tulemust „Mõõtmata“. Sellise toimingu kohta ei saa järeldada, et ajapiir on täidetud.

`npm run ops:load -- --patients 3000 --users 20` genereerib ajutisse andmebaasi patsiendid, mõõdab Microsoft Edge'is ja API kaudu tüüpilisi toiminguid (sisselogimine, esimene vaade, otsing, haigusloo avamine, kande salvestamine, patsiendi registreerimine) mitme samaaegse kasutajaga, kordab koormust varunduse ajal ja kirjutab aruande. Teadaolev piirang: API saadab tööruumi andmed tervikuna, mistõttu vastamisaeg kasvab patsientide ja samaaegsete kasutajate arvuga; tuhandete samaaegsete kasutajate jaoks oleks vaja leheküljeti päringuid ja serveripõhist andmebaasi.

## Dokumentatsioon

Rakenduses on **Abi** vaade, mis näitab alati paigaldatud versiooni dokumente ja võimaldab neist otsida. `npm run docs:pdf` loob dokumentidest PDF-failid kausta `dist/docs`.
