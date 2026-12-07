# CondominioSmart

App Android per le spese di un piccolo condominio: bollette dell'acqua e della luce scale, pulizia delle scale, letture dei contatori e acconti. I dati restano sul telefono.

## Installazione con Obtainium
1. In Obtainium tocca **Aggiungi app** e incolla l'indirizzo di questo repository.
2. Installa. Ogni nuova versione pubblicata nelle Release arriva come aggiornamento.

## Cosa fa
- **Home**: scadenze delle bollette con il tasto "Pagata", soldi ancora da ricevere, turno della pulizia del mese, prossimo turno della luce, saldo di chi paga con l'acconto, promemoria per le letture.
- **Acqua**: bollette con allegato (PDF o foto), divisione tra i condomini (quota fissa + consumi in percentuale o dalle letture dei contatori, oppure parti uguali), arrotondamento a 5 €, spunta di chi ha pagato, rate, avviso da mandare su WhatsApp come immagine o testo.
- **Letture contatori**: metri cubi di ciascuno, consumo tra una lettura e l'altra, controllo con il contatore generale.
- **Scale**: pulizia mese per mese (costo a passaggio × giorni del mese) e luce a bimestri, a turno tra i condomini del palazzo o in parti uguali.
- **Acconti**: le quote di chi paga con l'acconto si scalano da sole; estratto conto da mandare.
- **Grafici**: consumi per condomino, andamento tra le letture, bollette dell'acqua, spese dell'anno per condomino.
- **Notifiche** prima delle scadenze e il 1° del mese con il turno della pulizia.
- **Impostazioni**: condomini (modificabili, ordine dei turni), avvisi, backup completo con gli allegati, export Excel, salvataggio automatico in Documents/CondominioSmart.

## Sviluppo
- Il codice dell'app è in `index.html`, `app.js`, `styles.css` (funziona anche nel browser).
- `npm run build` prepara `www/`, `npx cap sync android` lo copia nel progetto Android.
- Ogni push su `main` costruisce l'APK firmato con GitHub Actions e lo pubblica come Release.
- La chiave di firma sta nei secret `KEYSTORE_BASE64` e `KEYSTORE_PASSWORD`.
