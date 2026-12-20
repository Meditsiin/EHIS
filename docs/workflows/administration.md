## Andmevahetus ja patsiendiportaal

### Dokumendi, nõusoleku või foto lisamine ning ravijuhu eksport
<!-- 38,174 | attachment scanned external pdf photo upload print anonymise export consent lisa fail foto väljavõte dokument manus prindi haiglas viibimise tõend stay certificate -->

1. Vali patsient ja **Andmevahetus → Dokumendid ja fotod → Lisa dokument või foto**. Vali fail või **Tee foto**. Kontrolli eelvaadet, ravijuhtu ja liiki ning sisesta pealkiri ja otsingusõnad. Vajadusel seosta fail operatsiooniga. Sobivad kuni 2 MB PDF-, JPEG-, PNG-, WebP-, GIF- või TIFF-failid.
2. Salvesta ja otsi lisatud dokumenti pealkirja või märksõna järgi. Ava see ja kontrolli sisu ning staatust. Nõusoleku fail ei muuda automaatselt uuringus osalemist ega ligipääsuõigusi.
3. Väljavõtteks vali arsti või residendina patsiendi haigusloos **Ekspordi ravijuht**, ravijuht, jaotised ja vajadusel anonüümimine. Kontrolli eelvaadet ning vali printimine või JSON-väljavõte. Kontrolli ka vabateksti enne faili jagamist.
4. Kui patsient vajab ainult haiglaravi kuupäevi, vali ligipääsu põhjuseks **Andmete väljastamine** ja ava **Haiglas viibimise tõend**. Avatud haigusloos leiad tõendi menüüst **Veel**. Kontrolli patsiendi isikusamasust, taotlust ja raviperioodi ning vali **Väljasta ja prindi**. Väljastamine logitakse.

### Teise haigla andmed ja riiklikud dokumendid
<!-- 150 | national records TIS query external hospitals cross hospital immunisation ambulance history document päring teise haigla kiirabikaart terviseportaal -->

1. Kohaliku haiglavõrgu puhul vali **Andmevahetus → Teiste haiglate andmed → Kontrolli kohalikku seisu**. Uue päringu jaoks vali avamise põhjus ja soovitud andmeallikas. Kontrolli haiglat, patsiendi vastet ja dokumendi kuupäeva.
2. Riikliku demopäringu jaoks vali **Andmevahetus → Välissüsteemid** ja sobiv toiming, näiteks **Päri teiste asutuste dokumente**, **Päri kiirabikaarti**, **Päri väliseid laboritulemusi (demo)** või **Päri immuniseerimispass (demo)**. Täida vorm ja käivita päring.
3. Ava **Saadud ja saadetud andmed** või vastava liidese sõnum. Erista varem talletatud kirjet värskest vastusest. Kohaliku režiimi või eraldatud partneri korral ei pruugi uusi andmeid saabuda. Tühi päring ei kinnita, et varasemaid dokumente pole.

### E-konsultatsioon ja riikliku dokumendi edastamine
<!-- 151,152 | econsult e-consultation specialist TIS national send publish TJT e-konsultatsioon vastus tervise infosüsteem -->

1. Asutusesisese konsultatsiooni jaoks koosta haigusloos saatekiri. Riikliku dokumendi demoks ava **Andmevahetus → Välissüsteemid → Saada riiklik dokument**. Vali dokumendiliik, näiteks e-konsultatsiooni taotlus, õige ravijuht ja adressaat ning kontrolli sisu enne saatmist.
2. Kontrolli **Liidesesõnumid** alt saajat, aega ja olekut. Saabunud vastus ava saadud andmetest ja kinnita tutvumine, kui seda küsitakse. Taotluse tehniline kinnitus ei ole eriarsti vastus.
3. **TJT avaldamise ülevaade (demo)** näitab kohalikku testitulemust. EHIS ei tõenda sellega dokumendi jõudmist päris tervise infosüsteemi.

### Seadmed, liidesesõnumid ja tõrke lahendamine
<!-- 152,162 | interfaces devices FHIR HL7 CDA RIS PACS LIS import export resend outage connector log liides sõnum seadmed saatmine viga -->

1. Patsiendi **Andmevahetus** näitab konkreetseid saabunud ja saadetud kirjeid. Vali liides ja sõnum, kontrolli suunda, aega, olekut ning patsiendi, tellimuse või uuringu seost. Standardipõhise andmevahetuse jaotises saab kontrollida näidisväljundit.
2. Administraator avab **Haldus → Seaded → Liidesed**. Kontrolli süsteemi režiimi, sõnumilogi, seadme liidese tunnust ja koodide teisendusi. Vale patsiendi või puuduva seosega sõnumit ära loe kinnitatud tulemuseks.
3. Testvastuse korral kasuta sobivat näidissüsteemi ja sama testtellimust. Pärast tõrke lahendamist kontrolli kõigepealt, kas kanne on juba olemas. Kontrolli ka tööloendist, kas vastus vajab veel eraldi kinnitamist. Liidesed on demod.

### Portaali sisselogimine, vastuvõtud ja terviseandmed
<!-- 148 | #portal patient portal login records confirm appointment cancellation download portal tühista vastuvõtt patsiendiportaal terviseandmed -->

1. Ava patsiendiportaal ja vali demopatsient või pakutav näidississelogimine. Kontrolli nime. Portaali ja töötaja seansid on eraldi.
2. Ava tulevane vastuvõtt ning vali **Kinnita, et tulen**, **Lisa kalendrisse** või **Tühista vastuvõtuaeg**. Tühistamisel lisa põhjus ja kontrolli varasemaid ning tühistatud vastuvõtte. Tuleku kinnitamine ei märgi kohapeal saabumist.
3. Vali **Minu tervis**. Otsi diagnoosi, tulemust, epikriisi või patsiendijuhist ja kontrolli kuupäeva. Vajadusel vali **Prindi terviseandmed**. Portaalis puuduv tulemus võib veel oodata avaldamist.
4. Alla 18-aastase lapse vanem (vastsündinu ema või lapse andmetes lähedasena märgitud vanem) valib päisest **Lapse andmed: <nimi>** ning näeb lapse vastuvõtte, terviseandmeid ja isikuandmeid. Tagasi oma andmetesse viib **Minu andmed**. Täiskasvanu lähedane näeb samamoodi **Esindajana: <nimi>**, kui töötaja märkis lähedase andmetes patsiendi nõusolekul **Portaali esindaja** ning nimi ja telefon ühtivad. Muudatusi ei tehta ja iga vaatamine jääb patsiendi kasutusajalukku.

### Portaali sõnumid, küsimustikud ja kodused mõõtmised
<!-- 148 | patient message reply questionnaire home measurement patient portal küsimustik kodune mõõtmine patsiendile sõnum -->

1. Töötaja avab patsiendi **Andmevahetus → Patsiendiportaal**, valib **Saada küsimustik**, määrab küsimustiku ja kontrollib saatmist. Kontrolli ka eelistatud keelt ja tõlgi vajadust.
2. Patsient avab **Küsimustikud**, täidab vastused ja valib **Saada vastused**.
3. Vali **Kodused mõõtmised**, mõõtmise liik, väärtus ja mõõtmise aeg ning **Salvesta mõõtmine**. Jaotises **Veresuhkur** saad ka sünkroonida demosensori viimase tunni väljamõeldud näidud.
4. Arst näeb mõõtmisi ja graafikuid jaotises **Andmevahetus → Patsiendiportaal** või valides **Jälgimisleht → Kodused mõõtmised**. Täpseid väärtusi näeb valikust **Kõik näidud**. Käsitsi sisestatud ja demosensori näidud kuvatakse eraldi. Kodused mõõtmised ei muuda palati elulisi näitajaid ega NEWS-i skoori.
5. Sõnumi jaoks vali ravimeeskonnast saaja ja **Saada sõnum**. Töötaja vaatab patsiendiportaali jaotises vastused üle ning valib **Vasta patsiendile**.

### Andmekaitsetaotlus, enda andmete koopia ja kasutusajalugu
<!-- 148,153 | privacy request access history consent download portability patient portal andmekaitse taotlus koopia kes vaatas -->

1. Ava portaalis **Minu andmete kasutamine → Kes minu andmeid vaatas**. Kontrolli kasutajat, osakonda, aega ning väljastamise või keeldumise kirjet. Töölauale edastused ava eraldi loendist. Koopia saamiseks vali **Laadi portaaliandmed alla**.
2. Vali **Andmekaitsetaotlused**, taotluse liik, vajadusel **Täpsustus** ja **Esita taotlus**. Kontrolli taotlust ja olekut.
3. Volitatud töötaja avab **Süsteem** all arhiveerimise ja säilitamise vaate, otsib taotluse ning dokumenteerib menetluse tulemuse. Taotluse esitamine ei kustuta haiguslugu.
4. Andmekaitsespetsialist näeb **Haldus → Auditilogi** kohal taotlusi patsiendi koodi, liigi ja täpsustusega. Avatud taotluse juures vali **Haigusloo vaatamised**. Lõpetatud taotluse puhul vali auditilogis vastava kirje juures **Avamised ja väljastused**. Töölauale edastuste nägemiseks märgi **Näita ka edastusi töötajate töölauale**. Edastus üksi ei tõenda, et töötaja haigusloo avas. Vali **Märgi täidetuks**, sisesta **Otsuse viide** ja soovi korral **Kokkuvõte patsiendile**. Patsient näeb kokkuvõtet portaalis, viide jääb sisemiseks. **Teavita kolleegi** saadab otsuse ja viite nt töötaja juhile.

## Kodeerimine, arveldus ja aruanded

### Ravijuhu teenuste sisestamine, kontroll ja tühistamine
<!-- 154,156,158 | coding billing services procedure service code cancel unperformed Tervisekassa arveldus teenus kodeeri tühista arverida -->

1. Arveldajana kontrolli sünniaega ja vali ravijuht kuupäeva järgi. Kontrolli haiglaravi ja EMO visiiti eraldi. Kliinilisel töökohal vali **Haiguslugu** ja konkreetne ravijuht. Ava **Veel → Teenused ja arveldus**. Kontrolli automaatselt tekkinud ridu ja allikat, et vältida sama teenuse korduvat lisamist. Teenuse võib registreerida arst, resident, õde või füsioterapeut.
2. Puuduva rea jaoks vali **Sisesta teenus**. Vali kehtiv kood ja kuupäev, märgi koht, kogus, töömaht ning seotud protseduurikorraldus, materjalid ja ravimid. Kui korraldus on täitmata, kontrolli enne arveldamist täitmise olekut.
3. Kontrolli koode ja blokeerivaid leide. Teenuseosutaja vahetusel kontrolli, millise episoodi ajal teenus osutati. Tegemata teenusel vaata üle ka algne korraldus. Eksliku manuaalse rea tühistamisel sisesta põhjus. Kodeerimisõigusega arveldaja või administraator saab kasutada **Kodeeri ümber**. Kontrolli juba koostatud arveid eraldi.

### Arve koostamine, omaosalus, ettemaks ja võlgnevus
<!-- 155 | invoice payer insurance copay prepayment estimate debt arve maksja omaosalus ettemaks võlgnevus -->

1. Arst, resident, õde, arveldaja või administraator valib **Teenused ja arveldus → Alusta arve koostamist**. Kontrolli arveldamata ridu, hindu, koguseid, varasemaid arveid ja sponsori kulusid. Õde võib arveid väljastada ka õhtuti ja nädalavahetustel.
2. Päises näed praegust kindlustust, arvel ravi alguse andmeid. Kontrolli maksjat. Eesti kindlustuse puudumisel vali vajadusel erakindlustus või Tervisekassa ja kinnita **Rahastamise alus**. Euroopa ravikindlustuskaardi, asendussertifikaadi või S2 puhul sisesta kontrollitud dokumendinumber. Patsiendi andmetes kehtiv EHIC täidab Tervisekassa, rahastamise aluse ja kaardi numbri ette. Märgi kindlustamata inimese vältimatu abi eraldi.
3. Omaosaluse arvel kontrolli voodipäevatasu ja erandeid. Piir on 5 eurot päevas kuni kümne tasulise päeva eest. Euroopa ravikindlustuskaardi või S2 korral vormista esmalt raviarve.
4. Ettemaksuks salvesta teenuste plaan ja vali **Küsi ettemaksuarvet**. Võlapäringuks vali **Kontrolli võlgnevust**.
5. Kontrolli eelkalkulatsiooni ja paranda vead. Vali **Saada arveldussüsteemi** ning kontrolli arve olekut demoliideses.

### Tagasi lükatud arve, kreeditarve ja ravimaht
<!-- 157 | rejected invoice correction credit rebill budget volumes contract parandus kreeditarve ravimaht arveldus tagasilükatud -->

1. Ava ravijuhu arve ja loe arveldussüsteemi vastust. Kontrolli puuduvaid koode, maksjat, teenuste kehtivust ja pärast arve koostamist tehtud muudatusi.
2. Arveldajana kontrolli teenuserea tunnust ja paranda lähteandmed ning vali tagasilükatud arvel **Saada parandatud arve uuesti**. Kreeditarve vajab eraldi õigust. Juba edastatud arve muudatusel sisesta põhjus ja vali oleku järgi **Saada parandus** või **Tühista kreeditarvega**. Kontrolli paranduse vastust.
3. Administraator näeb **Haldus → Asutus → Arveldus (demo)** all liidese logi, kliente ja maksjaid. Ravimahtude juures vali kuu ja teenuse liik ning võrdle planeeritud, osutatud ja arveldatud koguseid. Mahu muutmiseks vali **Muuda mahte**.

### Koondaruanne, kliiniline patsiendipäring ja tekstiotsing
<!-- 166,171 | report builder evaluation patient query data warehouse export CSV JSON full text otsing raport aruanne andmeait statistika -->

1. Ava **Aruanded → Ülevaated**, vali periood ja kuni kümme näitajat ning koosta ülevaade. Kohandatud päringuks vali **Raportikoostaja**, andmestik, periood, rühmitus, mõõdik ja filter. Kontrolli, kas loendad patsiente või kirjeid.
2. Käivita raport. Arst või administraator saab selle nimega salvestada. Kasuta tulemuse juures pakutavat CSV- või JSON-eksporti. Koondraport põhineb EHISes olevatel andmetel.
3. Arst, resident või administraator saab kasutada **Kliiniline patsiendipäring** või **Haiguslugude otsing** vaadet. Esimeses määra kliinilised filtrid, teises otsi dokumentatsiooni vabateksti. Need võivad näidata tuvastatavaid kirjeid. Otsing logitakse ja haigusloo avamiseks tuleb märkida alus.

## Haldus ja töökeskkond

### Uue rolli loomine, õiguste muutmine ja seansi lõpetamine
<!-- 175,178 | create role revoke access active session permission staff rights configure roles loo roll töötaja õigused ligipääs eemalda seanss -->

1. Administraator avab **Haldus → Töötajad → Rollid → Lisa roll**. Anna kood ja nimi, vali **Tööala** (ühised vaated, nt **Osakond ja tööloend**) ning määra toimingute, andmeväljade ja dokumendiliikide õigused. Kontrolli tegevusetuse piiri, uuringupatsientidega piiramist ja vestluse õigusi ning vali **Salvesta roll**.
2. Tugipersonalile vali tööala **Registratuuri töötaja**, **Osakonna assistent** või **Arveldaja** ja kontrolli osakonda. Assistent muudab oma osakonna patsientide kontakte; teise osakonna transporditellimus seda õigust ei anna.
3. Ava **Haldus → Töötajad**, otsi töötaja ja kontrolli rolli ning isiklikke õigusi. Rolli muutmine mõjutab kõiki selle kasutajaid; õiguse eemaldamisel kontrolli teisi rolle ja erandeid.
4. Salvesta, kontrolli tegelikke õigusi ja auditilogi. Ligipääsu kohe lõpetades lõpeta seanss **Süsteem → Olek** all. Töörolli vahetamine profiilis ei eemalda õigusi.
5. Määramata osakonnaga kontode vaikeosakonna eemaldamiseks vali **Haldus → Seaded → Kontode vaikeväärtused → Vaikimisi osakond → Vaikeosakond puudub**. Töötajale määratud osakond jääb alles.

### Pääsukaardi registreerimine ja blokeerimine
<!-- 175 | access card NFC badge register block lost card second check pääsukaart registreeri blokeeri kadunud kaart teine kontroll -->

1. Administraator avab **Haldus → Töötajad**, valib töötaja ja seejärel **Pääsukaart → Registreeri kaart**.
2. Töötaja puudutab kaardiga lauakaardilugejat või administraator sisestab kaardi numbri. Vali **Salvesta**. Server hoiab ainult kaardinumbri räsi.
3. Uus kaart asendab eelmise. Kadunud kaardi korral vali **Blokeeri kaart**; blokeeritud kaarti ei saa uuesti registreerida.
4. Kaardiga kinnitab töötaja ravimi teise kontrolli. Registreerimine ja blokeerimine on auditilogis.

### Koodiloendid, teenused, asutuse struktuur ja ressursid
<!-- 179,181 | catalogue codes import terminology ICD classification service prices resource structure department room equipment klassifikaator kataloog import osakond ressurss teenuskood -->

1. Vali **Haldus → Kataloogid**, seejärel õige loend. Teenuskoodide puhul kontrolli kehtivust just teenuse kuupäeval. Vaata üle kood, nimetus, ühik, hind ja kehtivus, kui need on loendis olemas.
2. Imporditavas loendis vali **Impordi failist**, kasuta näidatud veerge ja kontrolli eelvaates vigaseid või korduvaid ridu. Paranda need enne importi. Kontrolli pärast salvestamist loendi versiooni ja otsi muudetud koodi kasutusvormist.
3. **Haldus → Asutus** all muuda organisatsiooni struktuuri ja ressursse. Märgi arstid ja residendid oma üksuse töötajateks. Jagatud osakonna real vali **Täiendavad põhiosakonnad**. Nende ja ülemüksuse arstid näevad kõiki osakonna patsiente. Voodikohtade ajutine jaotus ligipääsu ei muuda. Mõnel ressursil tuleb eraldi avada broneeritavad ajad. Tellimuskomplekte hallatakse tellimuste kataloogis.

### Uus struktureeritud vorm, nähtavusreeglid ja avaldamine
<!-- 176 | structured custom dynamic form form builder data fields validation version publish user defined forms loo vorm väli andmeväljad mustand avalda -->

1. Administraator valib **Haldus → Kataloogid → Andmeväljad → Lisa väli**. Vali olemasolev või uus vorm. Määra välja nimi, tüüp, valikud, kohustuslikkus, piirväärtused ja nähtavus. Lisa sama vormi teised väljad. Salvesta mustand.
2. Vali **Katseta mustandit**, vorm ja testpatsient. Kontrolli eri vanuse ja soo puhul nähtavaid välju. Sisesta ka puuduv ja piiridest väljuv väärtus ning vali **Kontrolli katseväärtusi**. Katse ei lisa patsiendikannet.
3. Vali **Avalda mustand**, kontrolli mõjutatud vorme ja vali **Avalda vormid**. Kontrolli patsiendi haigusloos vahekaardilt **Erialakirjed** vormi nähtavust ning kasutaja täitmisõigust. Täidetud vormi talletamiseks vali **Salvesta vorm**.
4. Varasema versiooni taastamiseks vali **Veel → Versioonid → Taasta**. Kontrolli taastatud mustandit enne uuesti avaldamist. Salvestatud väljade otsing ja statistika on andmeväljade halduses.

### Patsiendiohutuse juhtumi teatamine ja menetlemine
<!-- 34 | incident safety event harm near miss reporting registry juhtum patsiendiohutus teata kahju -->

1. Vali patsiendi juurest **Teata juhtumist**. Kontrolli, kas teade seotakse patsiendi, ravimi või tellimusega. Patsiendita teate korral kontrolli, et seost poleks.
2. Sisesta juhtumi liik, toimumisaeg, juhtunu, kahju ning kohesed meetmed. Vaata teade üle ja vali **Teata**.
3. Enne menetluse algust saab teataja patsiendikaardi menüüst **Minu juhtumiteated** avada oma teate, valida **Paranda toimumisaega** ja salvestada uue aja koos põhjusega. Teate logis kuvatakse algne aeg, parandatud aeg, põhjus, parandaja ja paranduse aeg.
4. Volitatud menetleja leiab juhtumi **Haldus → Patsiendiohutus** alt ja saab toimumisaega parandada kuni juhtumi sulgemiseni. Menetleja dokumenteerib tehtud toimingud ja kontrollib olekut. Registrisse saatmine on demos eraldi toiming.

### Vestluse lubamine, mudelid, arutlustase ja kulu
<!-- 178,189 | AI chatbot configure grant model thinking reasoning effort role disable usage cost tehisintellekt vestlus mudel arutlustase kulu -->

1. Administraator kontrollib **Haldus → Seaded** all asutuse AI-teenust, selle seadistust ja vaikemudelit. Kui teenus on välja lülitatud, ei piisa rolli lubamisest.
2. Ava **Haldus → Töötajad → Rollid**, vali roll ja **Tehisintellekti vestluse õigused**. Märgi lubatud mudelid ja suurim arutlustase. Ainult kindlate mudelite lubamiseks eemalda asutuse vaikevalik. Kõigi valikute eemaldamine keelab vestluse selle rolli kaudu.
3. Kontrolli teisi määratud rolle, sest load ühinevad mudeli kaupa. Kasutaja valib mudeli ja arutlustaseme Eia vestluse päises nupuga **Vestluse seaded**. Kasutuse ülevaates kontrolli perioodi ja teenust. Puuduvad kuluandmed ei tähenda nullkulu.

### Süsteemi olek, jõudlus, hooldus ja varukoopiad
<!-- 186,187 | operations system status monitoring performance latency maintenance backups restore archive retention audit jõudlus varukoopia süsteem teavitus hooldus -->

1. Administraator valib **Süsteem → Olek**. Kontrolli keskkonda, versiooni, tööaega ja andmebaasi olekut. Aegluse korral ava **Jõudlus**, vaata viimase koormustesti aega ja tulemusi ning võrdle neid sama perioodi teadetega.
2. Kontrolli seireteavitusi ja vajadusel avalda kasutajatele hooldusteade. Kasutajatoimingute uurimiseks vali **Haldus → Auditilogi**, patsiendi lugemiste jaoks patsiendi enda vaatamiste logi.
3. Ava **Varukoopiad**, kontrolli viimast edukat koopiat ja kasuta kontrollimise toimingut. Kontroll ei taasta andmeid.
4. Taastamine asendab andmeid ja küsib kinnituseks varukoopia nime. Süsteem peatab salvestamise ajaks, mil ta teeb praegustest andmetest turvakoopia ja taastab valitud koopia. Säilitustähtaegu ja arhiivitud juhte hallatakse arhiveerimise vaates.

### Partnerhaigla andmevahetuse tõrge ja isolatsioon
<!-- 152,183 | partner hospital exchange incident isolation quarantine local mode outage andmevahetus haigla eraldatud intsident kohalik režiim -->

1. Ava **Süsteem → Andmevahetus**. Kontrolli partneri tunnust, viimast päringut ja ühenduse olekut. Erista kohalikku režiimi, ajutist tõrget ja teadlikult eraldatud partnerit.
2. Volitatud haldur saab intsidendi korral valida **Isoleeri haigla** ning lisada viite ilma patsiendiandmeteta. Kontrolli eraldatuse olekut ja dokumenteeri sõltumatu kanali kaudu teavitamine ning kättesaamine.
3. Registreeri kliinilise hinnangu viide. Taastamisel kontrolli intsidendi lahendust ja millisele partneri identiteedile luba kehtib. Varem kopeeritud kirje nägemine ei kinnita, et vahetus on taastunud.
