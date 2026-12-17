---
title: "È lento? Misuriamolo prima di riscriverlo"
seoTitle: "Misurare prima di riscrivere il codice lento"
date: 2026-12-17T08:00:00.000Z
description: "Un servizio lento sotto carico, tre strumenti e tre domande: k6 dice quanto, le tracce dicono dove, il benchmark se la riscrittura serve, poi si rimisura."
pillar: verificare
category: testing
mode: explanation
tags:
  - Performance Testing
  - k6
  - OpenTelemetry
  - BenchmarkDotNet
  - CI/CD
  - .NET
lang: it
draft: false
reviewed: machine
series: performance-engineering
seriesOrder: 30
summary:
  - label: "Problema"
    value: "«Ultimamente è lento», senza un numero, su un servizio che nessuno tocca da anni"
    note: "Con un utente il p95 è 51 ms, con venti è 651 ms"
  - label: "Scelta"
    value: "Tre strumenti, ognuno per una domanda: k6 da fuori, le tracce dentro la richiesta, il benchmark sul metodo da solo"
    note: "Prima la mossa che costa meno: aggiornare il runtime porta il p95 a 405 ms"
  - label: "Scoperta"
    value: "Di tre riscritture, una sola cambia il tempo del metodo"
    note: "Il metodo passa da 14,9 a 1,31 ms; le altre due non toccano il costo vero, i divieti"
  - label: "Risultato"
    value: "Da fuori, con venti utenti, il p95 scende da 405 a 186 ms"
    note: "La stessa prova gira in GitHub Actions, per ora senza soglia sul tempo"
openItems:
  - "Il servizio è una demo con dati sintetici, ricostruita dal dispatcher di un audit: 500 mezzi, 5.000 consegne, 2.000 divieti"
  - "Le misure sono di un portatile, con l'API in un container da 2 CPU: valgono i rapporti, i valori assoluti cambiano su un'altra macchina"
  - "Il job in pipeline non ha ancora una soglia sul p95: lo stesso codice su due runner ha fatto 815 e 1.394 ms"
  - "Le query, ora tre quarti della richiesta, non sono state toccate"
openNote: "I confini delle misure, prima di riportarle su un servizio vero."
---

«Ultimamente il dispatch è lento.» Arriva così, in una mail o in un ticket, senza un numero. Il codice è lo stesso di anni fa, e nel frattempo sono cresciuti gli utenti che lo usano nello stesso momento.

La reazione più comune è aprire il codice e riscrivere quello che sembra scritto male, oggi magari chiedendo a un assistente AI di ottimizzarlo. Si finisce con molte modifiche e nessun modo di sapere quale abbia cambiato qualcosa per chi aspetta la risposta.

Il caso di questo articolo è il servizio che ho portato a [.NET Conference 2026 Romagna](/talks/linq-2015-dotnet-11/): un'API .NET che assegna le consegne ai mezzi di una flotta, con query LINQ scritte alla vecchia maniera. È una [demo con dati sintetici](https://github.com/monte97/linq-lento-demo), ricostruita a partire dal dispatcher di un audit che ho fatto per un cliente. Rispetto a quello, che teneva la flotta in memoria, la demo legge i dati da PostgreSQL a ogni richiesta, e un budget di latenza non è fissato.

Il linguaggio conta poco. Gli strumenti hanno un equivalente in ogni stack, e il metodo resta lo stesso: misurare da fuori, trovare dove va il tempo, riscrivere un passo alla volta e rimisurare.

> **Per approfondire**: perché un numero di performance senza una baseline non si legge è in [Mille richieste al secondo non vogliono dire niente](/blog/verificare/testing/performance-senza-baseline/). Qui la baseline è la prima prova, con uno e con venti utenti.

## «È lento» diventa tre domande

Una lamentela non si misura. Le domande che la rendono misurabile sono tre:

- **Quanto aspetta** chi usa il servizio, anche nelle volte peggiori. La media nasconde proprio la richiesta che fa scrivere la mail.
- **Quanti utenti** lo usano nello stesso momento. Da solo un servizio può andare bene e in venti no.
- **Su quali dati**. Lo stesso codice cambia comportamento quando i dati crescono.

Il servizio del caso carica da PostgreSQL 500 mezzi, 5.000 consegne, 2.000 divieti e 20 zone, e li abbina con una regola sola: un mezzo prende una consegna se è nella sua zona e nessun divieto lo blocca (quel tipo di mezzo, in quella zona, in quella fascia oraria). Il codice è lo stesso da anni e gli utenti sono cresciuti: la seconda domanda è quella da cui partire.

## Una prova di carico medio, scritta come codice

Ogni tipo di prova di carico risponde a una domanda diversa, dallo smoke alla prova di rottura. La lamentela qui riguarda un giorno normale, e la prova giusta è il carico medio: venti utenti, come nei giorni normali di adesso.

Per farla uso [k6](https://grafana.com/docs/k6/latest/), lo strumento open source di Grafana Labs, per tre ragioni:

- la prova è uno script JavaScript, quindi sta nel repository accanto al servizio;
- gira come un binario solo, anche in un container o in un runner di CI;
- le soglie fanno uscire il comando con errore, quindi una pipeline sa da sola se la prova è passata.

La prova parte da un utente per 30 secondi, sale fino a venti in 60 secondi e resta a venti per altri 60:

```javascript
// k6 · lo script della prova · gli utenti
startVUs: 1,
stages: [{ duration: '30s', target: 1 },
         { duration: '60s', target: 20 },
         { duration: '60s', target: 20 }],
```

Ogni utente chiama l'endpoint, controlla che risponda 200 e ricomincia subito, senza pause. Lanciato con `--out csv=before-net8.csv`, k6 scrive ogni richiesta in un CSV con l'istante di partenza, il tempo di risposta e il numero di utenti attivi in quel momento.

### Con venti utenti il p95 è tredici volte quello con uno

![Grafico a punti del tempo di risposta di ogni richiesta durante la prova: con un utente i punti stanno in basso, mentre gli utenti salgono si alzano e si allargano, con punte oltre il secondo; sotto, il p95 con un utente a 51 ms e con venti a 651 ms](imgs/k6-uno-venti-utenti.webp)

Con un utente metà delle richieste risponde sotto i 47 millisecondi. A ogni utente in più i punti salgono in rampa, senza un gradino preciso. Con venti utenti, stesso codice e stessi dati, metà delle richieste sta sopra il mezzo secondo e alcune aspettano più di un secondo.

Il numero da tenere è il p95, il tempo sotto cui stanno 95 richieste su 100: 51 millisecondi con un utente, 651 con venti. Venti volte gli utenti producono un'attesa tredici volte più lunga, e la lamentela adesso ha un numero.

> **Per approfondire**: perché la media nasconde le richieste lente e come si leggono i percentili è in [RED dice quando è rotto. USE dice perché.](/blog/verificare/testing/red-use-quando-e-perche/).

## Prima si cambia quello che costa meno

Prima di aprire il codice conviene guardare dove gira. Il Dockerfile dice .NET 8, che è fuori supporto dal 10 novembre 2026 e va aggiornato comunque. Cambia una riga, la versione dell'immagine di build e di quella di esecuzione, e il codice resta quello vecchio:

```dockerfile
# docker/api.Dockerfile (accorciato)
ARG DOTNET=11.0
FROM mcr.microsoft.com/dotnet/sdk:${DOTNET} AS build
RUN dotnet publish … -f net${DOTNET}
FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET}
```

Con il runtime cambiano anche i default, per esempio [DATAS](https://learn.microsoft.com/dotnet/standard/garbage-collection/datas), il garbage collector che si adatta al carico, attivo da .NET 9. La prova è la stessa, sugli stessi dati e sulla stessa macchina:

![Le due prove sovrapposte, .NET 8 in grigio e .NET 11 in oro: con .NET 11 la linea del p95 resta più bassa per tutta la prova e non ha le punte oltre il secondo; sotto, il p95 con venti utenti da 651 a 405 ms e le richieste al secondo da 36 a 59](imgs/net8-net11.webp)

| | .NET 8 | .NET 11 |
|---|---|---|
| p95 con 1 utente | 51 ms | 28 ms |
| p95 con 20 utenti | 651 ms | 405 ms |
| richieste al secondo con 20 utenti | 36 | 59 |

L'aggiornamento da solo toglie più di un terzo del p95 sotto carico. Con venti utenti, però, 405 millisecondi sono ancora quattordici volte il tempo con uno, e la lamentela resta. Lo script resta nel repository: al prossimo aggiornamento, o al prossimo aumento di utenti, il confronto si rifà in due minuti e mezzo.

In qualunque stack la mossa che costa meno (runtime, immagine, configurazione) va misurata per prima, perché fissa il numero da cui partono tutte le riscritture successive.

## Le tracce dicono dove va il tempo

Per sapere in quale pezzo della richiesta va il tempo servono le tracce. [OpenTelemetry](https://opentelemetry.io/) ha un agente per .NET, la [strumentazione automatica](https://opentelemetry.io/docs/zero-code/dotnet/), che si aggiunge da fuori: nel compose bastano una cartella montata e qualche variabile d'ambiente, e il runtime lo carica prima del `Main`. Il codice vecchio resta con zero righe cambiate. ASP.NET Core, EF Core e Npgsql scrivono già le loro attività, e ognuna diventa uno span. Java e Python hanno un agente equivalente.

> **Per approfondire**: come si porta un servizio su OpenTelemetry e Grafana, collector compreso, è nella [serie sull'osservabilità](/blog/verificare/observability/); la strumentazione scritta a mano di una pipeline LINQ, con Grafana Tempo, è in [Vedere LINQ in azione](/blog/progettare/system-design/04-tracing-otel-grafana-tempo/).

Con un utente, 500 richieste, una per riga dalla più corta alla più lunga:

![Cinquecento richieste, una per riga: la parte blu, le query al database, finisce intorno ai 6 ms in tutte; la parte oro, dove non c'è nessuno span, arriva fino a 21-25 ms](imgs/tracce-prima.webp)

La mediana è 22 millisecondi. Le cinque query di EF Core a PostgreSQL finiscono a 6 millisecondi; dopo l'ultima ci sono 16 millisecondi senza nessuno span. Lì dentro c'è solo codice dell'applicazione, che l'agente non conosce, e più di due terzi di ogni richiesta passano da lì.

Le tracce decidono il primo bersaglio:

- se pesasse il blu, il tempo sarebbe nel database e si guarderebbero query, indici e quantità di dati caricati;
- pesa l'oro, e nell'endpoint dopo il caricamento c'è una chiamata sola, `Dispatcher.Before`: i 16 millisecondi sono lì.

In un servizio grande le chiamate dopo l'ultima query sarebbero cento. Il punto si stringe con uno span scritto a mano attorno alla chiamata sospetta, oppure con un profiler acceso mentre k6 gira.

## Il benchmark dice quanto vale una riscrittura

Le tracce dicono dove, ma non sanno quanto costa un metodo da solo: dentro una richiesta il tempo si muove per le query, la rete, il garbage collector e le altre richieste. La stessa richiesta, con un utente, in quattro prove di fila, va da 22,5 a 24,9 millisecondi di mediana. Per confrontare due versioni di un metodo serve un numero più stabile.

Uno `Stopwatch` attorno alla chiamata dà una misura sola, con il JIT ancora freddo. [BenchmarkDotNet](https://benchmarkdotnet.org/) ripete la misura fino a renderla affidabile. Sul metodo vecchio, con i dati del caso:

1. **La prima chiamata** prende 49,7 millisecondi, perché il JIT compila il metodo. Viene scartata.
2. **Il pilota** prova blocchi di chiamate sempre più grandi finché un blocco dura abbastanza da rendere trascurabile l'errore del cronometro, e sceglie 32 chiamate.
3. **Il riscaldamento** fa 11 iterazioni che butta, finché i tempi smettono di scendere.
4. **La misura** sono 37 iterazioni da 32 chiamate, da cui escono media e dispersione: 14,9 millisecondi, con mezzo millisecondo di dispersione.

Gira solo in Release, e nel report scrive versione del runtime, processore e sistema operativo, perché ha senso confrontare solo numeri della stessa macchina. In Java lo stesso lavoro lo fa [JMH](https://github.com/openjdk/jmh), in Go i [benchmark del pacchetto `testing`](https://pkg.go.dev/testing#hdr-Benchmarks), in Python [pytest-benchmark](https://pytest-benchmark.readthedocs.io/).

> **Per approfondire**: come si imposta BenchmarkDotNet e i benchmark dei singoli pattern LINQ su .NET 8 sono in [Quanto costa davvero LINQ?](/blog/progettare/system-design/02-benchmark-net8/). Quei numeri vengono da un'altra macchina e da un altro runtime, e non si confrontano con questi.

Il banco si prepara prima di riscrivere, come un test scritto prima del codice:

```csharp
// LinqDeepDive.Benchmarks/Benchmarks/DispatchModernoBenchmark.cs (accorciato)
[MemoryDiagnoser]
public class DispatchModernoBenchmark
{
    [GlobalSetup]
    public void Setup()
    {
        _data = DataGenerator.Generate(Scales.Get(Scale));
        var atteso = Dispatcher.Before(_data);
        Controlla("Passo1", atteso, DispatcherModerno.Passo1(_data));
        // ...stesso controllo per gli altri passi
    }

    [Benchmark(Baseline = true)]
    public DispatchResult Before() => Dispatcher.Before(_data);

    [Benchmark]
    public DispatchResult Passo1() => DispatcherModerno.Passo1(_data);
}
```

- `Baseline = true` sul codice vecchio fa uscire ogni altra riga come rapporto, e il rapporto regge da una macchina all'altra meglio del valore assoluto.
- Il setup confronta i risultati di ogni passo con quelli del codice vecchio e si ferma se cambiano. Confronta un riepilogo su un dataset solo: è un controllo di sanità, e i test veri restano necessari.
- `MemoryDiagnoser` aggiunge quanto alloca ogni chiamata, che con il garbage collector di mezzo conta quanto il tempo.

### Ogni strumento ha un punto cieco

| Strumento | Guarda | Risponde a | Da solo non sa |
|---|---|---|---|
| k6 | il servizio, da fuori | l'utente se ne accorge? | dove va il tempo |
| Tracce | ogni richiesta, da dentro | dove va il tempo? | quanto costa un metodo da solo |
| Benchmark | un metodo, da solo | la riscrittura serve? | se l'utente se ne accorge |

k6 e il benchmark sono tutti e due test di performance, uno sul servizio e uno sul metodo, nello stesso rapporto che c'è fra un test end-to-end e uno unit test. Il giro completo li usa tutti e tre e torna a k6 alla fine.

## Tre riscritture, e una sola cambia il metodo

Con il banco pronto, il metodo si riscrive un passo alla volta, ogni passo sopra il precedente, con le API arrivate in .NET dopo il codice originale. Ogni passo ha due numeri: quanto accelera il pezzo riscritto, e quanto cambia il metodo intero.

1. **Il conteggio delle consegne per zona**, riscritto con `CountBy` (.NET 9) e `LeftJoin` (.NET 10): un giro sulle consegne al posto di venti, uno per zona. Il conteggio passa da 284 a 23 microsecondi, dodici volte più veloce, ma pesava meno del 2% del metodo, che resta a 15 millisecondi.
2. **Le consegne che ogni mezzo libero può prendere**, con il `Join` che da .NET 11 restituisce direttamente la coppia mezzo e consegna. Ogni mezzo guarda le consegne della sua zona, 49 in media al posto di 5.000. Il metodo intero resta a 14,9 millisecondi, perché ogni coppia rilegge ancora tutti i 2.000 divieti.
3. **I divieti**, calcolati una volta sola prima di guardare le coppie: un `Join` fra divieti e consegne della stessa zona, poi un `HashSet` delle coppie vietate.

```csharp
// LinqDeepDive.Domain/Scenarios/DispatcherModerno.cs · Passo3
var vietate = data.Restrictions
    .Join(inAttesa, r => r.ZoneId, d => d.DestinationZoneId)
    .Where(c => c.Outer.BlockedSlot.Overlaps(c.Inner.PreferredSlot))
    .Select(c => (c.Inner.Id, c.Outer.VehicleType))
    .ToHashSet();
// ...per ogni coppia mezzo e consegna, una domanda sola:
    .Where(c => !vietate.Contains((c.Inner.Id, c.Outer.Type)))
```

I confronti con i divieti passano da 5,5 milioni a 99 mila. Il metodo intero scende da 14,9 a 1,31 millisecondi, undici volte più veloce, e alloca 324 KB invece di 1.719, con lo stesso risultato del codice vecchio.

Il primo passo ha accelerato un pezzo che pesava meno del 2%, il secondo ha lasciato dentro il ciclo il controllo dei divieti, dove stava il tempo. Senza il numero sul metodo intero sarebbero sembrati due successi, e il terzo, l'unico che contava, avrebbe potuto restare fuori.

> **Per approfondire**: i pattern LINQ che trasformano un'operazione lineare in quadratica, con i benchmark su .NET 8, sono in [quattro errori LINQ trovati in produzione](/blog/progettare/system-design/01-errori-produzione/).

## Di nuovo da fuori: 186 millisecondi

La stessa prova k6 dell'inizio, con lo stesso script, gli stessi dati e la stessa macchina, su .NET 11. Con venti utenti il p95 passa da 405 a 186 millisecondi, e le richieste al secondo da 59 a 134.

Le tracce, rifatte con la stessa strumentazione automatica, dicono dove è finito il guadagno:

![Mediana di 500 richieste prima e dopo la riscrittura: le query restano a 6 ms, il codice dell'applicazione scende da 16 a 1,8 ms, la richiesta intera da 22 a 8 ms](imgs/tracce-dopo.webp)

Il codice dell'applicazione passa da 16 a 1,8 millisecondi. Le cinque query restano a 6, come prima, e ora sono tre quarti della richiesta, che in tutto passa da 22 a 8 millisecondi.

Il servizio non diventa undici volte più veloce perché il metodo era il 71% della richiesta: anche portandolo a zero, la richiesta poteva accelerare al massimo di poco più di tre volte. Sotto carico il p95 scende di poco più di due. Il prossimo bersaglio, secondo le tracce, sono le query.

## La stessa prova, in pipeline

Una prova che gira solo sul portatile di chi l'ha scritta si rifà quando qualcuno se ne ricorda. Nel repository della demo la stessa prova la fa un job di GitHub Actions, per ora lanciato a mano, due volte su runner diversi. Ogni giro fa quattro passi:

1. **Prepara**: il codice, .NET 11, il PostgreSQL già presente nel runner, k6 scaricato dalla release ufficiale.
2. **Avvia**: l'API parte in Release, lo script aspetta che `/health` risponda, poi 5 secondi di riscaldamento per endpoint fuori dai numeri.
3. **Carica**: 10 secondi di salita e 60 a regime con 20 utenti; contano solo i 60.
4. **Salva**: per ogni endpoint un JSON come artifact, con p50, p95, richieste al secondo ed errori.

Le verifiche le fa k6 con due soglie:

```javascript
// load/carico.js (accorciato)
thresholds: {
  http_req_failed: ['rate==0'],
  checks: ['rate==1'],
},
```

Se una richiesta fallisce o un check non passa, k6 esce con errore e lo step diventa rosso. Sul tempo non c'è ancora una soglia: lo stesso codice su due runner diversi ha fatto un p95 di 815 e di 1.394 millisecondi. Con un rumore così una soglia sul p95 fallirebbe a caso. Il tempo accettabile lo decide chi conosce il servizio e i suoi utenti; quanto margine lasciargli in pipeline lo decide la misura del rumore. Il passo successivo è far girare, a ogni pull request, prima i test, poi benchmark e k6 contro il commit precedente, sullo stesso runner, e fissare il margine dopo aver misurato quanto varia lo stesso codice.

## Misura da fuori, trova dove, riscrivi a passi

Davanti al prossimo servizio lento, l'ordine è questo:

1. **Misura da fuori**, con pochi utenti e con molti, stesso codice e stessi dati. Senza un numero di partenza non si sa se si è migliorato.
2. **Fai la mossa che costa meno** (runtime, immagine, configurazione) e rimisura.
3. **Trova dove** con la strumentazione automatica, senza toccare il codice. Se il tempo sta nel codice dell'applicazione e non si capisce in quale metodo, un profiler acceso durante il carico lo stringe.
4. **Riscrivi a passi** con un benchmark sul metodo, il codice vecchio come baseline e il controllo che il risultato non cambi.
5. **Rimisura da fuori** con la stessa prova, e portala in pipeline.

Chiedere a un assistente AI di rendere il codice più veloce funziona, e nel mio caso, su un file solo, ha trovato il punto e l'ha riscritto bene. Le misure servono a sapere se la modifica è servita, i test a sapere che il risultato è lo stesso, e in pipeline valgono per le sue modifiche come per quelle di chiunque altro.

Una riscrittura costa giorni di lavoro, e la misura dice prima di cominciare quale delle riscritture possibili vale quel tempo. In questo caso era una su tre.
