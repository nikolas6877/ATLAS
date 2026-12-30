// Fehlercodes: einzige Quelle der Wahrheit. TUTORIAL.md wird daraus automatisch erzeugt (npm run docs).
export interface ErrDef { code: string; title: string; meaning: string; fix: string }
export const ERRORS: ErrDef[] = [
  { code: 'ATL-1001', title: 'Falsches Master-Passwort', meaning: 'Das eingegebene Passwort entschlüsselt den Datenschlüssel nicht.', fix: 'Tippfehler prüfen (Umschalt-/Feststelltaste, Tastaturlayout). Alternativ „Passwort vergessen“ und den Wiederherstellungsschlüssel verwenden.' },
  { code: 'ATL-1002', title: 'Wiederherstellungsschlüssel ungültig', meaning: 'Der Schlüssel passt nicht zu diesem Profil.', fix: 'Schlüssel genau wie ausgedruckt eingeben (Bindestriche egal). Prüfen, ob es das richtige Profil (echt/Demo) ist.' },
  { code: 'ATL-1003', title: 'Datendatei beschädigt', meaning: 'Die verschlüsselte Datei ist unvollständig oder verändert (Integritätsprüfung fehlgeschlagen).', fix: 'Unter Einstellungen → Sicherung die letzte Sicherung wiederherstellen. Die Dateien liegen in %APPDATA%\\ATLAS\\backups.' },
  { code: 'ATL-1004', title: 'Passwort zu schwach', meaning: 'Das neue Master-Passwort ist kürzer als 10 Zeichen.', fix: 'Eine längere Passphrase wählen, z. B. vier zufällige Wörter.' },
  { code: 'ATL-1005', title: 'Profil existiert nicht', meaning: 'Für dieses Profil wurde noch keine Datendatei angelegt.', fix: 'Einrichtung durchführen (Erststart-Assistent).' },
  { code: 'ATL-1006', title: 'Gesperrt', meaning: 'ATLAS ist gesperrt (Zeitüberschreitung oder manuell).', fix: 'Mit dem Master-Passwort neu anmelden.' },
  { code: 'ATL-2001', title: 'CSV nicht lesbar', meaning: 'Die Datei enthält keine erkennbare Tabelle.', fix: 'Datei im Texteditor öffnen. Es muss eine Kopfzeile geben. Trennzeichen ; , oder Tab werden erkannt.' },
  { code: 'ATL-2002', title: 'Spalten nicht zugeordnet', meaning: 'Für Datum und Betrag konnte keine Spalte gefunden werden.', fix: 'Im Import-Assistenten Datum- und Betragsspalte manuell wählen.' },
  { code: 'ATL-2003', title: 'Keine gültigen Zeilen', meaning: 'Alle Zeilen hatten ein ungültiges Datum oder einen ungültigen Betrag.', fix: 'Datumsformat (TT.MM.JJJJ oder JJJJ-MM-TT) und Betragsformat prüfen; Zuordnung korrigieren.' },
  { code: 'ATL-2004', title: 'Konto fehlt', meaning: 'Beim Import wurde kein Zielkonto gewählt.', fix: 'Zuerst unter Konten ein Konto anlegen und beim Import auswählen.' },
  { code: 'ATL-3001', title: 'YAXI-Schlüssel fehlen', meaning: 'Key-ID oder Secret für YAXI sind nicht hinterlegt.', fix: 'Einstellungen → Bankanbindung: YAXI_KEY_ID und YAXI_SECRET_KEY eintragen.' },
  { code: 'ATL-3101', title: 'Bank-Zugangsdaten abgelehnt', meaning: 'Die Bank hat Anmeldename oder Passwort/PIN nicht akzeptiert.', fix: 'Zugangsdaten unter Konten → Bankverbindung neu eintragen. Bei der Bank-Webseite prüfen, ob der Zugang gesperrt ist. Nicht mehrfach hintereinander probieren.' },
  { code: 'ATL-3102', title: 'Bestätigung abgebrochen oder abgelaufen', meaning: 'Die Freigabe in der Bank-App erfolgte nicht rechtzeitig oder wurde abgelehnt.', fix: 'Aktualisierung erneut starten und die Freigabe in der Bank-App innerhalb von 5 Minuten bestätigen.' },
  { code: 'ATL-3103', title: 'Bank verlangt Weiterleitung', meaning: 'Diese Bank nutzt einen Redirect-Ablauf, der noch nicht unterstützt wird.', fix: 'Vorübergehend CSV-Import nutzen und die Bank melden/abwarten.' },
  { code: 'ATL-3104', title: 'Netzwerkfehler', meaning: 'Der Dienst YAXI oder die Bank war nicht erreichbar.', fix: 'Internetverbindung prüfen, später erneut versuchen.' },
  { code: 'ATL-3105', title: 'Zeitraum von der Bank abgelehnt', meaning: 'Die Bank liefert die angefragte Historie nicht.', fix: 'ATLAS versucht automatisch kürzere Zeiträume. Bleibt es dabei, Zeitraum manuell kürzen.' },
  { code: 'ATL-3106', title: 'Unerwartete Bankantwort', meaning: 'YAXI lieferte ein unbekanntes Format.', fix: 'Einstellungen → Diagnose öffnen und den Fehlertext (ohne Zugangsdaten) weitergeben.' },
  { code: 'ATL-3107', title: 'Bankabruf teilweise fehlgeschlagen', meaning: 'Konten oder Salden kamen an, Umsätze eines Kontos jedoch nicht.', fix: 'Abruf wiederholen; bleibt das Konto leer, Umsätze per CSV nachladen.' },
  { code: 'ATL-4001', title: 'KI-Schlüssel fehlt', meaning: 'Für den gewählten KI-Anbieter ist kein API-Schlüssel hinterlegt.', fix: 'Einstellungen → KI: API-Schlüssel eintragen.' },
  { code: 'ATL-4002', title: 'KI-Anfrage abgelehnt', meaning: 'Der Anbieter hat die Anfrage zurückgewiesen (Schlüssel ungültig, Guthaben leer oder Modellname falsch).', fix: 'Schlüssel, Guthaben und Modellname prüfen.' },
  { code: 'ATL-4003', title: 'KI-Limit erreicht', meaning: 'Zu viele Anfragen (Rate-Limit).', fix: 'Kurz warten und erneut versuchen.' },
  { code: 'ATL-4004', title: 'KI nicht erreichbar', meaning: 'Netzwerkfehler zum KI-Anbieter.', fix: 'Internetverbindung prüfen.' },
  { code: 'ATL-5001', title: 'PDF konnte nicht erzeugt werden', meaning: 'Beim Erstellen des Berichts ist ein Fehler aufgetreten.', fix: 'Berichtsordner prüfen (Schreibrechte) und erneut versuchen.' },
  { code: 'ATL-6001', title: 'Datenbank-Migration fehlgeschlagen', meaning: 'Ein Update konnte die Datenstruktur nicht umstellen. Es wurde automatisch zurückgerollt.', fix: 'Das vor der Migration angelegte Backup (backups\\pre-migrate-*) bleibt erhalten. Bitte Fehlertext weitergeben.' },
  { code: 'ATL-6002', title: 'Daten stammen aus neuerer Version', meaning: 'Die Datei wurde von einer neueren ATLAS-Version angelegt.', fix: 'ATLAS auf die neueste Version aktualisieren. Ältere Programmversionen öffnen neuere Daten absichtlich nicht.' },
  { code: 'ATL-6003', title: 'Speichern fehlgeschlagen', meaning: 'Die Datendatei konnte nicht geschrieben werden (Platte voll, Schreibschutz, Virenscanner).', fix: 'Freien Speicher und Schreibrechte für %APPDATA%\\ATLAS prüfen.' },
  { code: 'ATL-6004', title: 'Sicherung nicht gefunden', meaning: 'Die gewählte Sicherungsdatei existiert nicht oder ist leer.', fix: 'Anderen Sicherungsstand wählen.' },
  { code: 'ATL-9001', title: 'Unerwarteter Fehler', meaning: 'Ein nicht vorgesehener Fehler ist aufgetreten.', fix: 'Einstellungen → Diagnose öffnen, Fehlertext kopieren (enthält keine Zugangsdaten).' }
]
export class AtlasError extends Error {
  code: string; hint: string
  constructor(code: string, detail?: string) {
    const d = ERRORS.find((e) => e.code === code) ?? ERRORS[ERRORS.length - 1]!
    super(detail ? `${d.title}: ${detail}` : d.title)
    this.code = d.code; this.hint = d.fix
  }
}
