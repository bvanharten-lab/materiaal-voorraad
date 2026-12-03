# Materiaal en voorraad (webapp)

Zelfstandige versie van de materiaal-app: werkt zonder Claude-account. Vrijwilligers loggen in met een link die ze per mail krijgen.

## Onderdelen

| Bestand | Wat het is |
| --- | --- |
| `index.html`, `style.css`, `app.js`, `logos.js`, `arise.png` | De app zelf (huisstijl volgens het layoutbook) |
| `store.js` | Verbinding met de database en het inloggen |
| `sync/Code.gs` | Google Apps Script dat de picklists in de productiesheets gelijkzet |

De database staat in Supabase, project `materiaal-voorraad` (`ywjsohqenoqiksrkfoyy`, regio Frankfurt).
De sleutel in `store.js` is de publieke sleutel en mag in de code staan. Wie wat mag zien en wijzigen is in de database zelf geregeld:

- **Beheerder**: alles.
- **Facilitair leider**: alleen de eigen weekenden; van andere weekenden alleen naam, datums en aantallen (nodig om "vrij" te berekenen). Kan de voorraad niet wijzigen, behalve via "Retour doorvoeren" van het eigen weekend.
- **Geen profiel**: niets.

## Eén keer instellen

### 1. App online zetten (GitHub Pages)
1. Maak op GitHub een repository `materiaal-voorraad` en zet deze bestanden erin.
2. Zet in de instellingen van de repository GitHub Pages aan voor de hoofdbranch.
3. Noteer het adres van de app.

### 2. Inloggen laten werken (Supabase, onderdeel Authentication)
1. Vul het adres van de app in als website-adres en als toegestaan adres om naar terug te keren na het inloggen. Zonder deze stap komt de inloglink op de verkeerde plek uit.
2. Stel een eigen mailserver (SMTP) in voor de inlogmails. De ingebouwde mailservice van Supabase verstuurt maar een paar mails per uur en is alleen bedoeld om te testen.

### 3. Eerste beheerder
Log direct na het online zetten zelf in. Wie als eerste inlogt terwijl er nog geen beheerder is, wordt beheerder. Daarna kan dat niet meer.

### 4. Sync met de productiesheets (Google Apps Script)
1. Maak op script.google.com een nieuw project en plak de inhoud van `sync/Code.gs` erin. Doe dit ingelogd met het account dat alle productiesheets mag bewerken.
2. Zet bij de projectinstellingen twee scripteigenschappen:
   - `SUPABASE_URL` = `https://ywjsohqenoqiksrkfoyy.supabase.co`
   - `SERVICE_KEY` = de geheime sleutel (service role) uit de API-instellingen van het Supabase-project. Deze sleutel mag nooit in de repository of in een mail staan.
3. Voer de functie `instellen` één keer uit en keur de gevraagde toegang goed. Daarna draait het script elke 5 minuten.

### 5. Profielen
Voeg in de app onder Profielen per vrijwilliger het e-mailadres en de naam toe en vink het weekend aan. Stuur ze daarna het adres van de app.

## Hoe de sync werkt
Per artikel vergelijkt het script drie dingen: de sheet nu, de app nu en de stand bij de vorige keer.

- Alleen de sheet gewijzigd: de app neemt het over.
- Alleen de app gewijzigd: de sheet neemt het over.
- Allebei anders gewijzigd: er wordt niets overschreven; in de app kiest iemand welke geldt.

Het script wijzigt alleen cellen met aantallen. Artikelen die wel in de app staan maar niet in de sheet, komen onderaan de picklist.
Namen die niet overeenkomen met de catalogus toont de app bij het weekend; die koppel je één keer met de hand.

## Persoonsgegevens
De app bewaart van gebruikers alleen e-mailadres, naam, profiel en toegewezen weekenden. Geen deelnemersgegevens.

## Aanmelden (sinds december 2026)

- Vrijwilligers melden zichzelf aan met e-mailadres en naam, zonder mail. Bij de eerste keer kiezen ze hun weekend (meerdere tegelijk kan). Daarna zien ze steeds alleen dat weekend, tot het geweest is: retour doorgevoerd, of de einddatum is meer dan 14 dagen voorbij. Dan volgt het keuzemenu opnieuw.
- Beheerders loggen altijd in met een inloglink in de mail. De database geeft beheerdersrechten alleen aan een sessie die zo is bevestigd.
- Alleen een hoofdbeheerder kan iemand beheerder maken, een beheerder verwijderen of een tweede hoofdbeheerder aanwijzen (Profielen).
- Nodig in Supabase: Authentication, Sign In / Providers, Email: "Confirm email" uit. Staat het aan, dan krijgt iedereen alsnog een mail.
- Let op: zonder bevestigingsmail is het e-mailadres de enige sleutel van een vrijwilliger. Wie het adres kent, kan dat weekend openen. Voorraad, overzicht en profielen blijven achter de inloglink.
