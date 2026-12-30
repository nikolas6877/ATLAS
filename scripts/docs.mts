import * as fs from 'node:fs'
import { ERRORS } from '../src/shared/errors.ts'
const out = process.argv[2] ?? 'TUTORIAL.md'
const rows = ERRORS.map((e) => `| \`${e.code}\` | **${e.title}** | ${e.meaning} | ${e.fix} |`).join('\n')
const md = `# ATLAS – Tutorial

ATLAS ist dein persönliches Finanz-Cockpit als Windows-Programm: Konten, Umsätze, Haushalt mit Limits in Prozent der Einnahmen, Depot, Zukunftsrechnung, PDF-Berichte und ein KI-Assistent. Alles liegt **verschlüsselt auf deinem Rechner**. ATLAS liest nur – es überweist nichts und kauft nichts.

---

## 1. Installieren und starten

1. ZIP **vollständig entpacken** (z. B. nach Downloads).
2. **\`INSTALL.bat\` doppelklicken.** Das Programm wird nach \`%LOCALAPPDATA%\\Programs\\ATLAS\` kopiert, Verknüpfungen auf Desktop und im Startmenü werden angelegt, ATLAS startet.
3. Danach startest du ATLAS über die Verknüpfung „ATLAS“ oder über \`START_ATLAS.bat\`.

Ohne Installation geht es auch: \`START_ATLAS.bat\` startet direkt aus dem entpackten Ordner.

**Wenn Windows warnt („Der Computer wurde durch Windows geschützt“):** Das Programm ist nicht digital signiert. Klicke auf *Weitere Informationen → Trotzdem ausführen*. INSTALL.bat entfernt außerdem den Sperrvermerk der Dateien.

**Update:** neues ZIP entpacken und wieder \`INSTALL.bat\` ausführen. Deine Daten liegen getrennt in \`%APPDATA%\\ATLAS\` und bleiben unverändert. Vor jeder Datenbank-Umstellung legt ATLAS automatisch eine Sicherung an (siehe Abschnitt 7).

**Deinstallieren:** \`DEINSTALLIEREN.bat\` (fragt, ob die Daten behalten werden sollen).

---

## 2. Erster Start

1. **Master-Passwort** festlegen (mindestens 10 Zeichen; eine Passphrase aus mehreren Wörtern ist stark und leicht zu merken).
2. **Wiederherstellungsschlüssel** notieren oder drucken. Er wird nur einmal angezeigt. Ohne Passwort *und* Schlüssel sind die Daten unwiederbringlich verloren – das ist der Preis echter Verschlüsselung.
3. Falls auf deinem Rechner noch der Ordner \`Downloads\\ATLAS_test\` mit deiner \`.env\` liegt, übernimmt ATLAS die **YAXI-Schlüssel** automatisch (sonst: *Einstellungen → Bankanbindung*).

Tipp: Über „Demo-Profil öffnen“ auf dem Anmeldebildschirm kannst du alles mit erfundenen Daten ausprobieren (Passwort \`demo-passwort-123\`). Das Demo-Profil ist vollständig getrennt von deinem echten Profil.

---

## 3. Die ersten 15 Minuten

### Konten anlegen (*Konten → Neues Konto*)
Du benennst Konten **selbst** und gibst ihnen eine **Rolle**:

| Rolle | Bedeutung |
|---|---|
| Verteilung | Hier landen die Einnahmen; von hier fließt Geld nach Plan weiter |
| Konsum | Hier wird ausgegeben; bekommt ein Budget |
| Investition | Depot/Broker; Einzahlungen gelten als Investition, nicht als Ausgabe |
| Reserve | Rücklagen mit Ziel in Monatsausgaben |

Die **IBAN** ist optional, hilft aber beim automatischen Erkennen von Umbuchungen.

### Daten laden (*Import & Bank*)
- **Bank verbinden:** Bank suchen, Zugangsdaten eingeben, „Verbinden und laden“. Beim ersten Mal holt ATLAS die **komplette Historie**, die die Bank liefert. Du bestätigst in der Bank-App.
  Die Zugangsdaten werden verschlüsselt gespeichert. Danach genügt **„Aktualisieren: Seit letztem Datenübertrag“** und die Bestätigung in der Bank-App. Es werden nur neue Buchungen ergänzt, nichts wird doppelt.
  Neue Konten, die beim Abruf auftauchen, erscheinen unter *Konten* mit dem Hinweis „Rolle festlegen“.
- **CSV-Import:** Konto wählen, Datei wählen. Ein Trade-Republic-Export wird automatisch erkannt, bei Bank-CSV ordnest du Spalten zu (wird gemerkt). Vorschau zeigt „neu / schon vorhanden“. **Dieselbe Datei kannst du gefahrlos mehrmals laden.** Jeder Import lässt sich unter *Verlauf* rückgängig machen.
- **Manuell:** *Umsätze → + Buchung*.

### Ordnen (*Umsätze*)
- **Posteingang:** Filter „Nur Posteingang“ zeigt unzugeordnete Buchungen. Kategorie wählen – ATLAS **merkt sich den Händler** und ordnet künftig automatisch zu (auch rückwirkend).
- Klick auf eine Zeile öffnet Details: Art ändern, auf mehrere Kategorien **aufteilen**, Notiz, einmalige Einnahme markieren.
- **Umbuchungen** (z. B. Verteilungskonto → Konsumkonto) erkennt ATLAS selbst und zählt sie weder als Einnahme noch als Ausgabe. Unsichere Paare erscheinen als Vorschlag zur Bestätigung.

### Haushalt planen (*Haushalt & Limits*)
- **Plan anlegen:** Wie viel Prozent der Einnahmen gehen auf welches Konto (Konsum, Investition, Reserve)? Welche Kategorien dürfen wie viel Prozent der Einnahmen verbrauchen?
- **Einkommensbasis** je Plan: *Ø der letzten 3 Monate* (ruhiger) oder *Einnahmen des Monats* (reagiert schneller).
- **Planversionen:** Jede Version gilt ab einem Datum. Alte Monate werden immer am **damals gültigen** Plan gemessen – gute und schlechte Zeiten werden so fair bewertet.
- **Epochen:** benannte Lebensphasen (z. B. Ausbildung, Berufsstart). Sie erscheinen in der Zeitraumauswahl und im Zeitraumvergleich.
- **Auswertung:** ehrlicher Rückblick (Trefferquote, Ø Plan gegen Ø tatsächlich, Median-Abweichung, schlechtester Monat, Trend), Auslastung je Monat, Verteilung Soll gegen Ist.

### Depot (*Depot*)
Wertpapiere kommen aus dem CSV-Import (Konto vom Typ „Depot / Broker“). Kursdaten holt ATLAS **nicht automatisch**. Stattdessen trägst du ab und zu den **Wert** ein (gesamtes Depot oder je Position, auch rückwirkend). Daraus entsteht der Verlauf: Zwischen bekannten Kursen (Käufe, Verkäufe, deine Bewertungen) wird gleichmäßig interpoliert. Die **Rendite (XIRR)** ist exakt, weil sie nur Zahlungen und den letzten Wert braucht. Gratis-Aktien haben als steuerlicher Einstand 0 €, werden in der Rendite aber zum Marktwert als Zugang gewertet.

### Zukunft (*Zukunft*)
- **Zinseszins & Sparplan** mit den exakten Formeln (siehe Abschnitt 6), Bandbreite per Monte-Carlo, Rückwärtsrechnung (Zielbetrag → nötige Sparrate, Zieldatum).
- **Liquiditätszeitstrahl:** typischer Monat plus geplante Ereignisse (Urlaub, Anschaffungen, Gehaltsänderung) mit Bandbreite.
- **Kann ich mir das leisten?** Ampel mit Wahrscheinlichkeit, unter 0 zu fallen.

### Berichte (*Berichte*)
Woche, Monat, Quartal, Jahr als PDF nach festem Muster (Ordner \`Dokumente\\ATLAS\\Berichte\`). Abschnitte, Reihenfolge und Schlusstext passt du unter „Vorlage anpassen“ an.

### Ask ATLAS (KI)
*Einstellungen → KI*: API-Schlüssel (Anthropic oder OpenAI) eintragen. Die KI sieht deine Daten **nur über gezielte Abfragen** (nie Passwörter oder Schlüssel), rechnet nichts selbst, sondern nutzt ATLAS-Werkzeuge. Chats werden verschlüsselt gespeichert und sind löschbar.
**Kosten niedrig halten:** günstiges Modell (Standard Haiku), nur die letzten Frage-Antwort-Runden werden mitgeschickt, System und Werkzeuge werden zwischengespeichert, Ergebnisse sind gedeckelt. Unter jeder Antwort siehst du die Tokens. Mit „KI darf Händlernamen sehen“ aus gibst du nur Summen und Kategorien weiter.

---

## 4. Wichtige Begriffe

- **Buchungsart:** Einnahme, Ausgabe, Umbuchung, Handel, Kapitalertrag (Dividende/Zinsen), Prämie, Steuer, Gebühr. Nur Einnahmen und Ausgaben prägen Sparquote und Limits.
- **Sparquote** = (Einnahmen − Ausgaben) / Einnahmen.
- **Limit** = Prozent der Einkommensbasis. Beispiel: Essen 15 % bei Basis 2.000 € = 300 €.
- **Prognose Monatsende:** Hochrechnung aus deinem typischen Tagesverlauf der letzten Perioden (nicht linear), mit Bandbreite. Die Ampel vergleicht sie mit dem Konsumbudget aus dem Plan.
- **Zahltag-Zyklus:** Unter *Einstellungen → Perioden & Steuern* kannst du die Periode statt am 1. an einem anderen Tag beginnen lassen.

---

## 5. Sicherheit

- Alle Daten, API-Schlüssel und Bankzugänge liegen in **einer verschlüsselten Datei** (AES-256-GCM). Der Datenschlüssel ist zufällig; dein Passwort (scrypt) und der Wiederherstellungsschlüssel schützen nur ihn. Passwort ändern geht daher sofort ohne Datenverlust (*Einstellungen → Sicherheit*).
- ATLAS öffnet **keine Ports** und hat keinen Webserver. Verbindungen gehen nur ausgehend: zu YAXI/deiner Bank (beim Abruf) und zum KI-Anbieter (bei Fragen). Die Oberfläche selbst hat keinen Netzwerkzugriff; Schlüssel und Passwörter erreichen sie nie.
- Automatische Sperre nach Leerlauf (Standard 10 Minuten), Sperren-Knopf links unten.
- Grenzen: ATLAS schützt nicht vor Schadsoftware auf deinem Rechner. Halte Windows aktuell und wähle ein starkes Master-Passwort.

---

## 6. Formeln (Zinseszins)

Monatlicher Effektivzins aus der Jahresrendite:

    i = (1 + r_pa)^(1/12) − 1

Endkapital bei Einzahlung am Monatsende (nachschüssig):

    FV = PV·(1+i)^n + PMT·(((1+i)^n − 1) / i)

Endkapital bei Einzahlung am Monatsanfang (vorschüssig):

    FV = PV·(1+i)^n + PMT·(1+i)·(((1+i)^n − 1) / i)

Sonderfall 0 % Rendite (i = 0): \`FV = PV + PMT·n\`

ATLAS prüft diese Formeln in automatischen Tests gegen eine Monat-für-Monat-Rechnung. Die Monte-Carlo-Simulation (log-normale Monatsrenditen) ist so kalibriert, dass ihr **Mittelwert** der Formel entspricht; der Median liegt darunter. Alle Renditen und Schwankungen sind **Annahmen**, keine Prognosen und keine Anlageberatung. Fondskosten (TER) werden von der Rendite abgezogen, Inflation separat als Realwert ausgewiesen.

---

## 7. Daten, Sicherung, Updates

- Daten: \`%APPDATA%\\ATLAS\\profiles\\real.atlas\` (verschlüsselt). Demo: \`demo.atlas\`.
- **Automatische Sicherungen:** täglich (14 Stände), vor jeder Datenbank-Migration und vor Wiederherstellungen, in \`%APPDATA%\\ATLAS\\backups\` oder deinem gewählten Ordner. Sicherungen sind selbst verschlüsselt. *Einstellungen → Sicherung* zeigt, erstellt und stellt wieder her.
- **Update-Sicherheit:** Die Datenbank hat eine Versionsnummer. Ein Update führt nummerierte Migrationen aus – erst nach Sicherung, nur im Speicher, gespeichert wird erst bei Erfolg. Bei einem Fehler bleibt alles unverändert (ATL-6001). Ältere Programmversionen öffnen neuere Daten absichtlich nicht (ATL-6002).
- **Vollexport:** *Einstellungen → Diagnose → Daten exportieren* schreibt eine lesbare JSON-Datei ohne Zugangsdaten und Schlüssel.

---

## 8. Fehlercodes

Meldungen in ATLAS enthalten einen Code wie \`ATL-3101\`. Die Tabelle gibt es auch im Programm (*Einstellungen → Diagnose & Fehlercodes*).

| Code | Titel | Bedeutung | Was tun? |
|---|---|---|---|
${rows}

---

## 9. Häufige Fragen

**Die Bank verlangt mehrmals eine Bestätigung.** Je nach Bank werden Konten, Salden und Umsätze einzeln freigegeben. ATLAS versucht, die Sitzung wiederzuverwenden; ob eine Bank das erlaubt, entscheidet die Bank.

**Wie weit reicht die Historie?** So weit, wie die Bank sie liefert. ATLAS versucht automatisch kürzere Zeiträume, falls die Bank den langen ablehnt.

**Ein Konto zeigt einen negativen oder falschen Saldo.** Trage unter *Konten → Kontostand* einen bekannten Stand ein. Der Kontoabgleich zeigt Lücken zwischen Umsätzen und Salden.

**Doppelte Buchungen?** Ausgeschlossen bei erneutem Import derselben Daten. Zwei echte gleiche Buchungen am selben Tag bleiben erhalten.

**Ein Import war falsch.** *Import & Bank → Verlauf → Rückgängig*.

**Passwort vergessen.** Anmeldebildschirm → „Passwort vergessen“ → Wiederherstellungsschlüssel.

---

## 10. Stand Version 0.1 und Ausblick

Enthalten: verschlüsselter Tresor, Erstanmeldung/Passwort/Wiederherstellung, Bankabruf per YAXI mit gespeicherten Zugängen, CSV-Import mit Doppelerkennung, Regeln und Lernen, Umbuchungserkennung, Haushalt mit Planversionen und Epochen, Limits in Prozent, Analysen (Kategorien, Händler, Kalender, Wochentage, Geldfluss, Muster, Zeitraumvergleich), Depot mit Bewertungsverfahren und XIRR, Zinseszins/Monte-Carlo/Liquidität/Leistbarkeit, PDF-Berichte mit anpassbaren Vorlagen, KI-Chat mit Werkzeugen.

Geplant für die nächsten Etappen: Depot-Planer (Umschichtung mit Freibetrag und Steuer-Näherung, Plan-PDF), Kennzahlen-Editor mit eigenen Formeln, Sparziele und Zielkonflikte, Plan-Optimierer, Periodenabschluss, erweiterte Berichte, weitere Bank-Abläufe (Redirect).
`
fs.writeFileSync(out, md)
console.log('TUTORIAL.md geschrieben:', md.length, 'Zeichen')
