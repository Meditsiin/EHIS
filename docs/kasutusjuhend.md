# EHIS – kasutusjuhend

EHIS (Estonian Health Information System, Eesti tervise infosüsteem) on kohalik e-tervisekaardi (EHR) demorakendus. Kõik patsiendid, töötajad ja asutused on väljamõeldud. Siit leiad töövaadete ülevaate ja menüüde indeksi. Sammud konkreetse tegevuse jaoks leiad jaotisest **Abi → Töövood**.

**Kasuta igas keskkonnas ainult väljamõeldud andmeid.** Ära sisesta, impordi ega dikteeri päris patsiendi andmeid. See kehtib ka siis, kui nimi või isikukood on asendatud. Toodangukeskkonna valimine ei anna luba kasutada rakendust patsientide raviks.

## Alustamine

- Ava rakendus veebilehitsejas aadressil, mille administraator on andnud (kohalikus paigalduses `http://127.0.0.1:4173/`).
- Vali sisselogimisviis ja demokonto. Konto vahetamiseks vali üleval paremal profiilinupu kõrval ukse ja noole ikoon **Logi välja** ning logi uue kontoga sisse.
- Keele valid profiiliakna jaotises **Keel** (**English** või **Eesti**). Valik jääb sellesse brauserisse meelde.
- Kui sul on mitu töörolli, vali **Profiil ja seaded → Tööroll → Salvesta profiil**. Tööroll muudab vaikimisi vaateid ja kande liiki. Avatud haiguslugu, autor ja määratud õigused säilivad.
- Külgriba ahendatakse nupuga **Ahenda külgriba**. Tahvelarvutis avaneb patsiendi haiguslugu ahendatud külgribaga. Kitsal ekraanil avaneb külgriba menüünupust ja sulgub Esc-klahviga.
- Vali kalendris päev, sisesta kellaaeg ja vajuta sisestusklahvi. Täistunni puhul piisab tunnist (`9` → `09:00`, `12` → `12:00`). Minutid sisesta kahe numbriga (`905` → `09:05`, `1347` → `13:47`). Kuupäeva saad sisestada ilma punktideta (`04122026 930` → `04.12.2026 09:30`).
- Nupp **Ajavalikud** avab tunnid ja minutid, mille saad valida hiire või puudutusega. Kinnita valik nupuga **Salvesta**. Nupp **Kohe** valib EHIS-e kehtiva kuupäeva ja kellaaja.

### Jagatud töökoht ja seansi lõpp

- Brauseri nuppudega **Tagasi** ja **Edasi** saad naasta varem avatud vaadetesse. Vahekaardile naastes kontrollib EHIS seanssi ja õigusi taustal. Õiguste muutumisel võib töövaade lähtestuda. Patsiendi nime pole brauseri vahekaardi pealkirjas. Kontrolli pärast navigeerimist haigusloo päises nime, isikukoodi ja valitud visiiti.
- Töötaja seanss lõpeb vaikimisi pärast 30 minutit tegevusetust, IT-administraatoril pärast 15 minutit. Kasutaja või rolli ajapiir võib erineda. Seansi pikim kestus on vaikimisi üks ööpäev.
- Enne töökoha üleandmist logi välja ja oota kinnitust. Sama seanssi kasutavad vahekaardid saavad väljalogimise teate. Aknast lahkumine ega selle sulgemine ei lõpeta seanssi. Kui väljalogimist ei saa kinnitada, lukusta töökoht ja proovi uuesti. Teisest seadmest lõpetatud seansi mõju võib ilmneda järgmise kontrolli ajal.

### Patsiendiportaal

Patsiendiportaalil (`/portal/`) ja töötaja töövaatel on eraldi seansid. Kui kasutasid mõlemat, logi mõlemast välja. Patsiendiportaalis asub nupp **Logi välja** külgriba allservas, kitsal ekraanil ülemise menüüriba paremas servas. Seanss lõpeb pärast 15 minutit tegevusetust või hiljemalt tund pärast sisselogimist.

Keele muutmiseks vali päises oma nimi ja jaotises **Keel** kas **Eesti** või **English**. Enne sisselogimist saad keele valida otse sisselogimislehel.

Jaotises **Kodused mõõtmised** saad lisada vererõhu, veresuhkru ja kehakaalu näite. Peritoneaaldialüüsi vahetuse saad lisada aktiivse peritoneaaldialüüsi ajal. Varasemad näidud jäävad ajalukku. Vali **Veresuhkur**, et sisestada näit käsitsi või proovida demosensori andmete sünkroonimist. Demosensor kasutab ainult väljamõeldud andmeid.

Vahekaardile või aknasse naastes kontrollib portaal ligipääsu taustal. Avatud vaade jääb kontrolli ajal nähtavaks. Kui ligipääsu ei saa kinnitada, peidab portaal andmed. Jaotise vahetamisel ning nuppude **Tagasi** ja **Edasi** kasutamisel küsib portaal serverilt värsked andmed. Kontrolli päises patsiendi nime. Saatmata vormiandmed säilivad sama seansi ajal jaotise ja keele vahetamisel. Lehe uuesti laadimisel, konto vahetamisel või seansi lõppemisel need kustuvad.

## Patsiendi leidmine ja haigusloo avamine

1. Vali külgribal **Patsiendiloend**. Vaikimisi on valitud **Käimasolev ravi**. Kõigi ravistaatuste nägemiseks vali **Kõik olekud**. Vaates **Välja kirjutatud** näed iga patsiendi viimast haiglaravi. Valik **Varasemad haiglaravid** avab vanemad ravijuhud samas loendis.
2. Vali ulatus: **Minu patsiendid** (ka sinu meeskondade patsiendid), **Minu osakond**, **Varem ravitud** või **Kõik patsiendid**. Kolleegi patsientide nägemiseks vali **Kõik patsiendid** ja töötaja filtrist tema nimi.
3. Kirjuta otsinguväljale nimi, isikukood või haigusloo number. Nimekiri kitseneb kirjutamise ajal.
4. Klõpsa patsiendi nimel. Kui patsient ei ole sinu raviteamis ega osakonnas, küsitakse juurdepääsu põhjust; põhjus salvestatakse juurdepääsulogisse.

Haigusloo päises on patsiendi nimi, vanus, sugu, isikukood ja asukoht. Nimel klõpsates avanevad **Patsiendi andmed**, kus saab muuta kontaktandmeid, lähedast, veregruppi, kaalu, allergiaid, haigusi ja asukohta.

### Uuringutes osalemine ja ajutine ligipääs

**Patsiendi andmed → Kliinilised uuringud** näitab patsiendi uuringusse kaasamise kirjeid koos oleku ja nõusoleku kuupäevaga. Uuringu nimel klõpsates avaneb kaasamise kirje; näiteks Leo Andersil on seal HEART-EE. **Ava kliinilised uuringud** viib sama patsiendi uuringute vaatesse. Varem vabatekstina sisestatud uuringud säilivad jaotises **Muud dokumenteeritud uuringud**.

Arst või resident valib **Patsiendi andmed → Ajutine ligipääs**, otsib kolleegi ja määrab kestuse tundides või päevades. Kontrolli lõppaega, lisa eesmärk ja vali **Anna ligipääs**. Ligipääs lõpeb määratud ajal või haiglaravi lõppemisel.

### Päis ja viimased mõõtmised

Päises on isikuandmed, asukoht, allergiad, ravipiirangud ja viimased näitajad. Vali **Rohkem patsiendiandmeid**, et kontrollida valitud ravijuhtu, raviarsti, õdesid, mõõtmisaega ja autorit. Kitsal ekraanil keri nuppe külgsuunas.

## Haiguslugu

- Ülaservas on valitud ravijuhu nimi. Klõpsa sellel, et valida mõni muu visiit või haiglaravi. Valik kehtib ka teistel vahekaartidel.
- Analüüside riba rühmitab kõrvalekalded: **Halveneb**, **Muud kõrvalekalded** ja **Paraneb**. Normis tulemustest on näha arv. Tulemusel klõpsates avaneb graafik.
- Vasakul on **Ravi kulg**, paremal diagnoosid, **Ootel ja tegemata** ning haigla ja kodused ravimid ühes tabelis.
- Valitud ravijuhu **Epikriis** või **Vahekokkuvõte** avaneb ravijuhu nime kõrval olevast nupust. Mitme dokumendi korral on seal menüü **Kokkuvõtted**.
- **Väljakirjutamine ja üleviimine** koondab epikriisi koostamise, väljakirjutamise ja üleviimised. Muud toimingud on menüüs **Veel**.
- Arhiveeritud haigusjuhul on märge **Arhiveeritud**; selle andmed on endiselt loetavad.
- Vali sündmuse liik. Rea või noole vajutamisel näed kogu kannet ja lubatud toiminguid. Ajajoonel on ka korraldused, vastused, protseduurid, ravimisündmused ja üleviimised.
- **Probleemide loend** on jaotises **Diagnoosid**. Diagnoose lisavad arstid ja residendid RHK-10 kataloogist.
- Uue diagnoosi aknas võimaldab **Varasemad diagnoosid** valida sama patsiendi varasema koodi. Vaata diagnoos käesoleva ravijuhu jaoks üle ja salvesta eraldi. Varasema diagnoosi ravijuht, autor ja aeg säilivad uue diagnoosi päritoluandmetes.
### Intensiivravi jälgimine

Arst, resident või õde valib statsionaarse patsiendi andmetes **Raviprofiil → Intensiivravi**. Avaneb jälgimise, infusioonipumpade, tegevuste ja TISS-76 vahekaart. Uus haiglaravi algab üldravi profiiliga. Voodivahetus profiili ei muuda. Üldravi taastamisel jäävad varasemad kanded loetavaks.
### Erialakirjed ja õendus

- Ava **Erialakirjed** ning vali näiteks **Kliinilised uuringud** või **Toitumine**.
- **Sõeluuringute andmed** on avatav ka siis, kui patsiendil pole praegu vajalikku sõeluuringut. Sama otsetee on haigusloo tegevuste menüüs. Päise **Sõeluuring** nupp ilmub siis, kui patsiendile on sõeluuring vajalik, ja avab sama patsiendi sõeluuringute vaate.
- **Toitumine → Patsiendi toidutellimused** näitab avatud patsiendi menüüd, piiranguid ja lisatoitu valitud kuupäevaks ning toidukorraks. **Koduse toitmisravi teenused** näitab selle patsiendi teenuseid, vastutajat ja järgmise kontakti kuupäeva. **Ühised töövahendid** koondab eraldi märgistatud ühiskasutuse vahendid, näiteks toitmise teatmikud või kliiniliste uuringute registri ja kandidaatide otsingu; patsiendiandmete kuvamine järgib ligipääsuõigusi.
- **Õendusabi → Õendusplaan → Eluliste näitajate mõõtmisajad** näitab tavapäraseid vitaalnäitajate mõõtmisaegu ning kehtivat tihendatud jälgimise sagedust, kui see on määratud. **Muuda tavapäraseid mõõtmisaegu** võimaldab aegu muuta, lisada või eemaldada. **Salvesta mõõtmisajad** salvestab ajad kellaaja järjekorras ja asendab senise tihendatud mõõtmissageduse. Need on kliinilise jälgimise ajad; neid hallatakse õendusplaanis.
### Dialüüsi kalender ja broneerimisluba

- Vali **Erialakirjed → Dialüüs**. Seerial määra nädalapäevad, algus ja seansside arv. Kontrolli kattuvusi. Dialüüsikohad töötavad ka riigipühadel.
- Välise koha lisamiseks vali **Vastuvõtuajad → Veel → Ava vastuvõtuajad → Ruum → Uus haiglaväline dialüüsikoht**. Sisesta igale kohale eraldi nimi ja määra ajad. Koht ilmub ruumide kalendrisse ja dialüüsiseeria broneerimise valikusse. Demo ei võta teise asutusega ühendust.
- Arst või resident määrab broneerimisloa kehtivuse ja seansside arvu nädalas. Portaalis broneerimiseks märgi **Luba patsiendil aegu broneerida**. Piirang hõlmab kõiki kohti ja dokumenteeritud seansse. Päevas on lubatud üks seanss.
- Loa lõpetamisel säilivad varasemad broneeringud. Vabasta aeg eraldi valikuga **Tühista vastuvõtt**.
### Haigusjuhu eksport

Vali **Ekspordi haigusjuht**, episood ja jaotised. **Väljatrükk** võimaldab salvestada PDF-i, **Andmefail (JSON)** laadib alla masinloetava faili. **Pseudonüümi haigusjuht** eemaldab otsesed tunnused, kuid kuupäevad ja vabatekst võivad isiku siiski paljastada. Administraator saab valikud mallina salvestada.

## Teiste haiglate andmed

**Kohalikus režiimis** on haiglatevahelised päringud ja uuendused peatatud. Kohalikus haigusloos saad tööd jätkata ja alles olevaid koopiaid vaadata. Kontrolli varem saadud andmeid enne kasutamist sõltumatust allikast.

1. Ava patsiendi haigusloos **Andmevahetus → Teiste haiglate andmed**. Vaate kasutamiseks peab sul olema patsiendiandmete vahetamise õigus. Kasuta ainult väljamõeldud andmeid.
2. Vali **Kontrolli kohalikku seisu**. Varem saadud kirjete lugemiseks vali **Vaata kohalikke koopiaid** ja ava haigla kirjed. Näed andmete allikat, viiteid, kuupäevi ja valitud andmeid. Kohalike koopiate lugemisel ei saadeta teistesse haiglatesse päringut. Kirjeid saab ainult lugeda.
3. Uute andmete saamiseks vali **Haigusloo avamise põhjus** ja seejärel **Küsi andmeid teistest haiglatest**. Kõigile loetletud haiglatele peale eraldatud haiglate saadetakse väljamõeldud patsiendi isikukood, sinu töötajaandmed ja päringu põhjus. Andmed väljastanud haigla registreerib päringu.
4. Kui haigla on **Eraldatud** või uuendused pole saadaval, saad kohalikus haigusloos tööd jätkata. Kontrolli varem saadud teavet ja selle põhjal tehtud otsuseid. Kui juhtumist teatatakse ajal, mil haiguslugu on juba avatud, vali uuesti **Kontrolli kohalikku seisu**.

## Vastuvõtt osakonda ja voodi määramine

- **Võta ravile** avab statsionaarse haigusjuhu. Vali osakond ning kohe vaba voodi või **Määra voodikoht hiljem**. Voodita patsient kuvatakse haigusloos ja osakonna nimekirjas märkega **Ootab voodikoha määramist**, ilma vaba voodit hõivamata.
- EMO saab patsiendi osakonda üle anda voodit määramata. Osakonna õde avab hiljem **Patsiendi andmed → Asukoht** ning valib osakonna vaba voodi.
- Eksliku EMOst osakonda üleviimise korral vali patsiendi haigusloos **Tühista osakonda üleviimine** ja sisesta põhjus. See parandab poolelioleva korraldusliku üleviimise: statsionaarne haigusjuht tühistatakse ning sama EMO visiit avatakse uuesti. Varasem EMO ravikoht peab olema vaba; pärast üleviimist tehtud kliinilised kanded takistavad tühistamist.
- Muud osakonna- ja voodivahetused saad tagasi pöörata **Patsiendi andmed → Muudatuste ajalugu → Võta muudatus tagasi** kaudu. Varasema voodikoha saadavust kontrollitakse enne taastamist.

## Dokumenteerimine

1. Ava vahekaart **Dokumentatsioon** ja vajuta **Uus kanne**.
2. Vali dokumendi liik ja visiit ning kirjuta tekst. Autor ja kuupäev tulevad sisselogitud kasutajalt.
3. Vali **Allkirjasta ja salvesta** või juhendatava rollis **Saada allkirjastamiseks**.

Poolelioleva kande säilitamiseks haigusloos vali **Salvesta mustand**. Kui lahkumisel kuvatakse hoiatus salvestamata muudatuste kohta, saad lahkumise tühistada ja tööd jätkata. Kui brauser lubab ajutist salvestamist, saab pärast lehe uuesti laadimist sama patsiendi kandeaknas taastada kuni 30 minuti vanuse ajutise koopia. See võimalus kehtib ainult sama vahekaardi ja seansi piires. Väljalogimisel, seansi aegumisel või konto vahetamisel ajutine koopia kustub.

Kannet saab muuta ainult selle autor. Varasemad versioonid jäävad muudatuste ajalukku. Pikkusepiiranguga väljade all näidatakse kirjutamise ajal kasutatud ja lubatud märkide arvu (näiteks 120 / 200).

Dokumentatsiooni reas ja laiendatud sündmuses on õiguste järgi nähtavad **Paranda sissekanne**, **Lisa täiendus** ja **Muudatuste ajalugu**. Parandamisel saad sisestada põhjuse; põhjuse kohustuslikkus järgib asutuse seadet. Ajalugu näitab algset ja salvestatud teksti kõrvuti koos muudatuste, põhjuse, autori ja ajaga. Täiendus salvestatakse eraldi kandena ning algne kanne säilib.

## Skoorid ja skaalad

### Skoori lisamine patsiendi haigusloosse

1. Vali patsiendi raviepisood ja ava **Haiguslugu → Veel → Skoorid**. Aknas **Skoorid ja skaalad** saad väljal **Otsi skoori** otsida nime või lühendi järgi.
2. Vali kasutusel olev skoor. Kontrolli eeltäidetud andmeid ja nende allikaid, täida puuduvad väljad ning kontrolli arvutatud tulemust.
3. Arst, resident, õde või füsioterapeut saab valida **Salvesta haigusloosse**. Kui soovid tulemust ka päevikusse lisada, ava salvestatud tulemus ja vali **Lisa tulemus päevikusse**.

**Child-Pugh** on sisseehitatud skoor. Otsi sõnaga „Pugh“ ja ava **Child-Pugh**. Kontrolli üldbilirubiini, albumiini ja INR-i väärtusi ning proovide kuupäevi. Täida astsiidi ja hepaatilise entsefalopaatia väljad. Vaata arvutatud tulemus ja klass üle ning vali **Salvesta haigusloosse**. Kui skoor on välja lülitatud, saab administraator selle uuesti kasutusele võtta.

**MELD-Na** kasutab [OPTN-i 2016. aasta valemit](https://optn.transplant.hrsa.gov/media/1575/policynotice_20151101.pdf#page=4). Kontrolli, et üldbilirubiini ja kreatiniini (µmol/L), INR-i ning naatriumi (mmol/L) tulemused pärineksid samast hindamiskorrast. Vasta viimase seitsme päeva dialüüsi küsimusele. Kontrolli tulemust enne salvestamist.

### Skoori loomine või lubamine kogu haiglas

1. Administraator avab **Haldus → Seaded → Skoorid ja skaalad**. Kui skoor on loendis, märgi selle real **Kasutusel** ja vali **Salvesta kasutatavad skoorid**. Olemasolevat skoori pole vaja uuesti luua.
2. Puuduva skoori jaoks vali **Lisa skoor**. Sisesta **Skoori nimi** ja soovi korral **Lühinimi**.
3. Lihtsa punktisumma jaoks kirjuta väljale **Küsimused, üks real** 1–30 rida. Näidisvorming valikvastuste jaoks on `Küsimus: A = 0; B = 2` (2–10 vastust). Märkeruudu jaoks sobib `Tunnus = 1`. Vastuste punktid liidetakse.
4. Väljale **Vahemikud, üks real** saab lisada kuni 10 vahemikku kujul `0 = I` ja `3 = II`, igaüks eraldi real. Arv on vahemiku alumine piir. Need on vormingu näited. Kliinilise skoori jaoks kasuta haiglas kinnitatud kriteeriume, ühikuid, punkte ja piire.
5. Sisseehitatud või haigla lisatud skoori muutmiseks vali **Muuda**. Eraldi skoori loomiseks vali **Tee koopia** ja anna koopiale uus nimi. Uue skoori loomisel avab **Täpsem redaktor · valemid ja haigusloo andmed** samad võimalused.
6. Lisa arvuväli, valikvastus või märkeruut. Arvuvälja **Andmeallikas** võimaldab kasutada analüüsitulemust, elulist näitajat, patsiendi andmeid või varem salvestatud skoori. Kontrolli ühikut ja lubatud väärtusi. Märkeruudu saab siduda RHK-10 koodi algusega. Eeltäidetud väärtusi saab enne salvestamist parandada.
7. Anna igale väljale kordumatu tunnus. Näiteks kui kehakaalu (kg) tunnus on `weight` ja pikkuse (cm) tunnus `height`, siis kehamassiindeksi valem on `round(weight / pow(height / 100, 2) * 10) / 10`. Valemi arvudes kasuta kümnendpunkti. Vahemiku näide on `0 | neutral | I`. Funktsioonid leiab valemi koostamise juhendist.
8. Vali **Salvesta mustand**. Mustand on nähtav ainult administraatoritele ja senine avaldatud versioon jääb kasutusse. Jätkamiseks vali **Muuda mustandit**. Nupp **Kustuta mustand** eemaldab pärast kinnitamist ainult mustandi.
9. Vali **Katseta skoori**. Sisesta väljamõeldud väärtused käsitsi või muuda ja rakenda haigusloo näidisandmeid. Kontrolli tulemust, vahemikke ja piirväärtusi. Testvastuseid ei salvestata haigusloosse. Muudatuste tegemiseks vali **Tagasi redaktorisse**.
10. Pärast kontrollimist vali **Avalda skoor**. Uus skoor on vaikimisi kasutusel. Varem salvestatud tulemustel säilivad algsed vastused ja tõlgendus.

## Ravimid, analüüsid ja piltdiagnostika

- **Ravimid**: **Uus ravimimäärang** määrab ravimi, annuse, manustamisviisi ja sageduse. Päeva- ja nädalavaates märgitakse manustamised.
- **Analüüsid** näitab tulemusi paneelide kaupa. Analüüdi nimel klõpsates avaneb trend. Tellimiseks vali **Uus analüüsitellimus**. Vaates **Kõik analüüsid** on rühma alguses sagedamini kasutatavad analüüsid. Vaates **ELHR** saad sirvida registrist tellitavaid analüüse. Ava kummaski vaates **Kõik rühmad** ja vali näiteks **Mikrobioloogia** või **Immunoloogia**. Kerimisel laaditakse järgmised analüüsid automaatselt. Rühma vahetamisel jäävad valitud analüüsid tellimusse. Üksiku analüüsi kiireks tellimiseks märgi selle kõrval ruut **CITO**.
- **Piltdiagnostika**: tellimused, uuringud ja vastused; pildivaatur on demo.

Labori- ja piltdiagnostikatellimuse kõrval näed patsiendi dokumenteeritud allergiaid, haigusi ning asjakohaseid varasemaid vastuseid koos aja ja allikaga. Lemmikud, paneelid ja tellimuskomplektid on tellimisvaates kättesaadavad. Varasema tellimuse korduskasutamisel vaata valik, ajastus ja näidustus üle ning märgi ülevaatamise kinnitus. Uue tellimuse juures säilib algse tellimuse allikas; varasemaid ohutusküsimuste vastuseid üle ei kanta.

Tellimuse detailides on dokumenteeritud etappide ajad, tagasilükkamise või tühistamise põhjus, järgmise tegevuse vastutaja ning seotud teavituse olek vastavalt kasutaja õigustele. Uute töövoomuutuste ajalugu säilib; vanade puuduvate etappide aegu ei oletata. Teenuse täitja näeb ka hiljuti tühistatud ja tagasi lükatud tellimusi. Vastuse ülevaatamine seotakse konkreetse versiooniga ning muudetud vastus vajab uut ülevaatamist.

**Lisa ettevalmistusjuhend** näitab valitud teabelehe kogu teksti, mida saad enne salvestamist patsiendi jaoks muuta. **Loobu** viib tagasi sama tellimuse juurde. Lisatud juhendil on nupud **Muuda juhendit** ja **Eemalda juhend**. Eemaldamine tühistab seotud demoteavituse; varasem tekst ja muudatused säilivad ajaloos ning auditilogis. Kui keegi teine on juhendit vahepeal muutnud, ava enne uut muutmist või eemaldamist selle kehtiv versioon.

## Ambulatoorsed analüüsid ja järelkontroll pärast haiglaravi

Võid planeerida mõlemad juba statsionaarse raviepisoodi ajal. Uut ambulatoorset visiiti pole selleks vaja avada. Analüüsitellimus ja järelkontroll vormistatakse eraldi.

### Vereanalüüsid pärast väljakirjutamist

1. Ava **Uus tellimus → Labor** või kasuta otseteed **Analüüsid → Uus analüüsitellimus**. Vali analüüsid või pakett ja kontrolli valikut samas aknas.
2. Vali väljal **Raviepisood** valik **Visiidita: seotakse proovi võtmisel**. Kontrolli, et valituks ei jääks praegune haiglaravi.
3. Vali **Proovivõtu aeg → Muu aeg…** ja sisesta kavandatud proovivõtu kuupäev ja kellaaeg. Vaata valikud üle ja klõpsa **Esita tellimus**.

Proovi võtmisel seob EHIS tellimuse siis avatud raviepisoodiga. Kui patsient on veel haiglaravil, võib selleks olla sama haiglaravi. Kui avatud raviepisoodi pole, loob EHIS eraldi ambulatoorse laborivisiidi. Tellimus ei broneeri telefonivisiiti ega seo analüüse automaatselt tulevase vastuvõtuga.

### Telefonivisiit ilma kindla ajata

**Kaugvisiit** vajab broneerimisel vaba aega. Visiidil pole valikut **Ilma ajata**. Nupp **Uus ambulatoorne visiit** alustab visiiti kohe. Kui tahad telefonikontakti alles planeerida, on arstil ja residendil kaks võimalust.

- **Ainult järelkontrolli plaan.** Ava **Haiguslugu → Väljakirjutamine ja üleviimine → Järelravi juhis** (ambulatoorsel visiidil menüüs **Visiidi lõpetamine**). Kirjuta väljale **Järelravi juhis** näiteks „Telefonikontakt pärast vereanalüüside vastuste saabumist“ ja vali **Salvesta**. Juhis ei lisa patsienti ootenimekirja ega broneeri aega.
- **Saatekiri ambulatoorsesse ootenimekirja.** Vali **Haiguslugu → Uus tellimus → Konsultatsioonid** ja klõpsa eriala nimel.
  Aknas **Uus saatekiri** muuda **Saaja** vaikevalik **Konsultatsioon osakonnas** sobivaks erialaks rühmast **Ambulatoorne vastuvõtt**.
  Kontrolli raviepisoodi ja kiireloomulisust. Kirjuta väljale **Küsimus**, millal on vaja telefonikontakti. **Saada saatekiri** jätab taotluse aega ootama. Kõnet ei algatata automaatselt.

Kui soovid hiljem aja broneerida, vali **Vastuvõtuajad → Broneerimata saatekirjad → Broneeri**. Vali aknas **Broneeri vastuvõtt** sobiv vaba aeg ja **Visiidi liik → Kaugvisiit**. Broneerimiseks on vaja vastavat õigust ja ligipääsu kalendrile.

## Osakond, vastuvõtuajad ja raviülesanded

- **Voodikohad** näitab voodite seisu ja patsientide nimekirja osakonna ligipääsuõiguste järgi. Üksiku haigusloo avamise õigus, näiteks konsultatsiooniks, ei anna automaatselt ligipääsu kogu osakonna patsientidele ega nende toitmisandmetele. Osakonnajuhataja saab muuta vabade voodite olekut.
- **Vastuvõtuajad → Vastuvõtud** näitab ambulatoorseid vastuvõtte päeva, nädala või kuu kaupa. Seal saab aegu broneerida, avada ja blokeerida. Nädalavaates saad külgsuunas kerides liikuda ka eelmisse ja järgmisse nädalasse. Kuuvaates saad kerida valitud kuu piires ning kuud vahetada nooltega. Kuuvaates ava kuupäeval klõpsates kõik selle päeva vastuvõtud. Aknas **Broneeri vastuvõtt** on vabade aegadega kuupäevad alla joonitud.
- **Vastuvõtuajad → Ressursikasutus** näitab töötajate, ruumide ja seadmete hõivatust nädala kaupa. Aruandes nädalat vahetades jäävad vastuvõtukalendri kuupäev ja filtrid alles.
- **Vastuvõtuajad → Ootenimekiri** võimaldab patsiendi nõusolekul broneerida uute aegade avamisel esimese sobiva plaanilise vastuvõtu valitud erialal või kindla arsti juures. SMS või e-kiri salvestatakse demo väljundkausta.
- **Raviülesanded** koondab sulle määratud tööd, õdedel ka ravimiringid ja mõõtmised.
- Arsti **Minu töö ülevaade** patsientide avalehel koondab lõpetamata kanded, konsultatsioonid ning ülevaatamata ja ootel vastused. **Õendustöö ülevaade** ülesannetes koondab valitud osakonna ja ulatuse saabumised, proovivõtu, ravimite manustamise, mõõtmised ja määratud ülesanded. Igal real on järgmine tegevus, vastutaja, ooteaeg ja dokumenteeritud tähtaeg. Tegevusnupp avab õige patsiendi ning lähteülesande.
- **EMO** avab jälgimistahvli. **Operatsioonid** avab operatsiooniploki vaate.

## Aruanded

Vali külgribal **Aruanded**. Koondaruanded näitavad arve. Haiguslugude otsinguks on vaja eraldi õigust.

- **Ülevaated**: vali päeva-, kuu- või aastaülevaade ja periood, märgi kuni 10 näitajat (näiteks haiglasse vastuvõtud, väljakirjutamised, ambulatoorsed visiidid, dokumentatsiooni kirjed, laboritellimused) ja vajuta **Koosta ülevaade**. Tulemus näitab iga näitaja arvu, patsientide arvu, eelmise perioodi arvu ja jaotust tundide, päevade või kuude kaupa.
- **Raportikoostaja**: vali andmed, periood, rühmitus (päev, kuu, aasta või andmeväli), mõõdik (kirjete või patsientide arv) ja soovi korral filter. **Koosta raport** näitab tulemuse. Arstid ja administraatorid saavad raporti nimega salvestada ja jagada kõigi töötajatega.
- **Haiguslugude otsing** (arstid, residendid, administraatorid): vabatekstiotsing kõigi patsientide dokumentatsioonist. Täpitähti ei pea kirjutama. Iga otsing kantakse auditilogisse ja tulemusest haigusloo avamisel küsitakse juurdepääsu põhjust.

## Abi ja dokumentatsioon

Ava **Abi → Töövood** ja vali teema ning tegevus. Otsing hõlmab kõiki dokumente ja avab valitud jaotise. **Prindi** prindib kogu avatud dokumendi või salvestab selle PDF-ina.

## Tehisintellekti abiline

EHIS-e tehisintellekti abiline on **Eia** (EHIS Intelligent Assistant). Ava vestlus parema alanurga nupust või klahviga `/`. Mudeli või arutlustaseme muutmiseks vali päises liuguritega nupp **Vestluse seaded**. Esc sulgeb avatud seaded või minimeerib vestluse. **Peida Eia ekraani servale** jätab paremale servale väikese saki.

Küsi näiteks „Eia, mida ma siin teha saan?“, „Kus tellida kopsuröntgenit?“ või „Kuidas lisan Child–Pugh skoori?“. Vestlus jääb vaate vahetamisel avatuks.

Abiline võrdleb küsimust juhendite, sinu õiguste, vormide väljade, tellimuste kataloogi ja asutuse seadetega. Vajadusel küsib ta ühe lisapäringuga täpsemaid tööjuhiseid. Abiline ei näe salvestamata sisestusi ega kõiki ekraanil olevaid nuppe.

Valik **Kaasa haiguslugu** lubab saata valitud raviepisoodi lubatud kliinilised andmed tehisintellekti teenusele. Kui abiline tuvastab kasutusjuhiste küsimuse, edastab ta haigusloost ainult valitud raviepisoodi liigi ja oleku. Sõnum ja varasemad küsimused lähevad teenusele ka siis. Andmete edastamine logitakse. Üldküsimuse korral eemalda valik. Patsiendi, raviepisoodi või selle valiku muutmine tühjendab vestluse. Nimekirjades patsiendi andmeid ei kaasata.

Küsi näiteks „Kuidas ühendada patsiendi topeltkirjeid?“. Eia kirjeldab samme ja võib pakkuda nuppu töövaate või vormi avamiseks. Patsiendi valik jääb sulle. Topeltkirje korral ava uuem kirje. Nupp **Kontrolli topeltkirjet** avab märkimise vormi või juba märgitud kirjel administraatorile ühendamise eelvaate.

Kui avad haigusloo vormi juhise juurest, leiad sammud vormi algusest valikuga **Eia juhised**. Kui palud koostada näiteks saatekirja, radioloogiatellimuse või ülesande, saab Eia täita osa välju. Kontrolli patsienti, ravijuhtu ja kõiki välju, sealhulgas vaikeväärtusi. Salvesta, saada või kinnita ise tavalisel vormil. Vestluse nupp ei salvesta kannet, ei esita tellimust ega ühenda kirjeid. Kasuta ainult väljamõeldud andmeid.

## Administraatorile

Vali teenus asutuse seadetes. Rolli muutmisel määra jaotises **Tehisintellekti vestluse õigused** lubatud mudelid ja suurim arutlustase. Vaikimisi on lubatud asutuse vaikemudel kuni keskmise arutlustasemega. Tühjenda kõik mudelivalikud, kui roll ei peaks vestlust kasutama. Mitme kliinilise rolli õigused liituvad iga mudeli puhul eraldi.

### Haiglate andmevahetus ja intsidendid

1. Ava **Süsteem → Andmevahetus**. Värskenda vaadet, kontrolli partneri nime ja tunnust ning viimase päringu tulemust. Nurjunud päring üksi ei tähenda, et haigla on isoleeritud.
2. Kui kahtlustad partnerhaiglas turvaintsidenti, vali **Isoleeri haigla**. Sisesta tundliku teabeta intsidendi viide. Kontrolli, et olek on **Eraldatud**. Otsus kehtib sinu asutuses. Teiste haiglate haldurid peavad andmevahetuse oma asutuses eraldi peatama.
3. Teavita iga haiglat kokkulepitud sõltumatu kanali kaudu. EHIS ei saada teadet. Talleta eraldi saatmise ja kättesaamise kinnituse viited. Häire märkimine loetuks ei kinnita partneri vastust.
4. Palu kliinilisel juhil hinnata partnerilt saadud andmeid ja nende põhjal tehtud raviotsuseid. Vali **Registreeri kliiniline hinnang** ja sisesta hinnangu viide. Patsiendiandmeid registrisse ei kanta.
5. Valehäire korral dokumenteeri uurimise tulemus ja luba andmevahetuse taastamiseks. Kinnitatud turvarikke korral jääb senine identiteet isoleerituks. Uue identiteedi kasutamine eeldab asendamist, taastamise sõltumatut kontrolli ja eraldi tagasivõtmise otsust. Järgi [intsidendi lahendamise juhendit](hospital-incident-response.md).

### Töötajad, õigused ja seaded

**Haldus** (ainult administraatoritele) sisaldab töötajaid, asutuse seadeid, katalooge ja auditilogi.

Kasutaja määratud vormide muutmiseks ava **Haldus → Kataloogid → Andmeväljad**. Ühe välja muutmiseks vali selle nimi. Uue välja lisamiseks vali **Lisa väli**. Vali olemasolev vorm või **Uus vorm** ja sisesta uue vormi nimi. Kui mustand on salvestatud, näed vormide loendis mustandit. Statistika ja salvestatud väärtuste otsing kasutavad avaldatud välju.

1. Määra välja liik, valikud, kohustuslikkus, piirväärtused ja nähtavusreeglid ning vajuta **Salvesta mustand**. Mitme välja muutmiseks, järjestamiseks või eemaldamiseks vali **Loo mustand** või **Muuda mustandit**. Sama mustandi saad avada ka jaotises **Kataloogid → Kasutaja määratud andmeväljad**. Failist lisamiseks vali lisatoimingute menüüst **Impordi mustandisse**. Mustandi salvestamine ei muuda haiguslugudes kasutatavaid avaldatud vorme.
2. Vali **Katseta mustandit** ning katsetatav vorm ja patsient. Saad muuta ainult katsetamiseks kasutatavat vanust ja sugu, et kontrollida näiteks laste, täiskasvanute või ühe soo jaoks nähtavaid välju. Need valikud ei muuda patsiendi tegelikke andmeid.
3. Sisesta katseväärtused ja vali **Kontrolli katseväärtusi**. Kontroll kasutab vormi kohustuslikkuse, valikute, piirväärtuste ja nähtavuse reegleid. Katseväärtusi patsiendi haiguslukku ei salvestata.
4. Kui mustand on üle vaadatud, vali **Avalda mustand**. Kontrolli avaldamisaknas vorme ja versiooni ning kinnita nupuga **Avalda vormid**. Alles see teeb salvestatud mustandi haiguslugudes kasutatavaks; varem salvestatud patsiendiväärtused säilivad.

Avaldatud versioonide vaatamiseks vali **Veel → Versioonid**. Varasema versiooni **Taasta** loob sellest mustandi, mille saad enne uut avaldamist üle vaadata ja katsetada. Taastamine ei vaheta kohe haiguslugudes kasutatavat vormi. Teiste kataloogide tavaline salvestamine ja taastamine jääb vahetult kehtivaks.

### Süsteem ja hooldus

- **Olek**: töös olek, keskkond, versioon, tööaeg, andmebaasi vastus ja maht, mälu, päringute arv ja vastamisajad, avatud teavitused, taustaprotsessid (käivita, peata, jätka, katkesta) ja sisselogitud seansid (seansi saab lõpetada).
- **Andmebaas**: tabelid ja ridade arv, terviklikkuse kontroll, logi kirjutamine andmebaasi, tihendamine ning seadistuse eksport ja import (ilma patsiendiandmeteta).
- **Varukoopiad**: **Tee varukoopia kohe**, varukoopiate loend, **Kontrolli** ja **Taasta**. Taastamiseks tuleb sisestada varukoopia nimi; enne taastamist tehakse praegusest seisust turvakoopia. Ajakavas määratakse varundamise sagedus ja varukoopiate säilitusaeg. Uued koopiad on krüpteeritud. Taastamisel säilivad kehtivad paroolid ja kasutajaõigused.
- **Andmekaitsetaotlused** kuvatakse arhiveerimise ja säilitamise vaates. Menetle taotlus, seejärel sisesta otsuse viide ja märgi tulemus. Patsient näeb otsust portaalis. Otsuse märkimine ise ei muuda haiguslugu.
- **Arhiveerimine**: säilitustähtajad (kliinilised andmed vähemalt 30 aastat, juurdepääsulogi, aegunud sisselogimised, teavitused) ja arhiveerimisreeglid (RHK-10 koodi algus ja kuude arv pärast haigusjuhu sulgemist). **Arhiveeri kohe** käivitab töö kohe, muidu käib see kord päevas.
- **Teavitused**: automaatsed teavitused serveri vigade, aeglaste päringute, ebaõnnestunud või hilinenud varunduse ja andmebaasi vigade kohta; teavitusreeglid, kanalid (veebikonks ja e-post on demokanalid) ja **hooldusteade**, mida näidatakse kõigile kasutajatele ekraani allservas.
- **Jõudlus**: viimase koormustesti tulemused vastamisaja nõuete kaupa.

Kui rakendus ei tööta toodangukeskkonnas, näidatakse ekraani allservas keskkonna nime (näiteks **Testkeskkond**).

## Menüüde ja nuppude indeks

| Koht | Menüü või nupp | Mida teeb |
|---|---|---|
| Külgriba | Patsiendiloend | Patsientide nimekiri, otsing, raviteamid, patsiendi registreerimine |
| Külgriba | Voodikohad | Voodid ja osakonna patsiendid |
| Külgriba | Vastuvõtuajad | Ambulatoorsed vastuvõtud, broneerimine, ressursid |
| Külgriba | Raviülesanded / Tööloend | Määratud tööd, ravimiringid, labori ja radioloogia töö |
| Külgriba | EMO | EMO jälgimistahvel ja saabumised |
| Külgriba | Operatsioonid | Operatsioonitellimused, päevaplaan, ootenimekiri, statistika, kataloogid |
| Patsiendi haigusloo vahekaart | Intensiivravi jälgimine | Intensiivravi patsiendi monitooring, infusioonipumbad ja TISS-76; varasemad kanded jäävad loetavaks |
| Külgriba | Haldus | Töötajad, seaded, auditilogi |
| Külgriba | Aruanded | Ülevaated, raportikoostaja, haiguslugude otsing |
| Külgriba | Abi | Dokumentatsioon ja otsing |
| Külgriba | Süsteem | Seire, andmebaas, varukoopiad, arhiveerimine, teavitused, jõudlus |
| Haiguslugu | Haiguslugu | Visiidid, sündmused, diagnoosid, epikriis |
| Haiguslugu | Dokumentatsioon | Arsti, õe, füsioterapeudi ja konsultatsiooni kanded |
| Haiguslugu | Ravimid | Ravimimääramised ja manustamised |
| Haiguslugu | Analüüsid | Tulemuste tabel, trendid ja uued analüüsitellimused |
| Haiguslugu | Piltdiagnostika | Uuringud ja vastused |
| Haiguslugu | Erialakirjed | Patsiendi erialakirjete valik ning eraldi sõeluuringute, kliiniliste uuringute ja toitmise vaated |
| Haigusloo tegevused | Sõeluuringute andmed | Patsiendi sõeluuringud ka siis, kui parajasti pole sõeluuring vajalik |
| Õendusabi → Õendusplaan | Eluliste näitajate mõõtmisajad | Tavapäraste mõõtmisaegade ja kehtiva jälgimissageduse ülevaade ning aegade muutmine |
| Haiguslugu | Ekspordi haigusjuht | Väljavõte printimiseks või failina, soovi korral anonümiseeritult |
| Haiguslugu | Visiitide ajalugu | Muudatuste ajalugu ja tagasipööramine |
| Päis | Kasutaja nimi | Profiil, keel, parool ja väljalogimine |
| Päis | Patsiendi nimi | Patsiendi andmed ja juurdepääsulogi |
| Patsiendi andmed | Ajutine ligipääs | Töötaja otsing, enda määratud kestus tundides või päevades ning ligipääsu andmine |
| Parem alanurk | Tehisintellekti abiline Eia | Vestlus avatud vaate, haigusloo ja kliiniliste küsimuste kohta |
