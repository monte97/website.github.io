---
title: "Dove sono finiti i tuoi token? Un sistema di agenti seguito con OpenTelemetry"
seoTitle: "Agenti AI seguiti con OpenTelemetry"
date: 2026-12-07T07:30:00.000Z
description: "Un assistente a cinque agenti sbaglia un orario con un 200: log, metriche e trace trovano dove si spende, il testo spiega perché, il Collector taglia il conto."
pillar: verificare
category: observability
mode: explanation
tags:
  - Observability
  - OpenTelemetry
  - AI Agents
  - GenAI
  - FinOps
lang: it
draft: true
reviewed: machine
summary:
  - label: "Problema"
    value: "Un agente può sbagliare senza errori: una risposta sbagliata, un 200, e i token pagati per intero"
    note: "Il percorso lo sceglie il modello: la stessa domanda, trenta volte, ha fatto 17 percorsi diversi"
  - label: "Scelta"
    value: "Strumentare gli agenti come servizi, con log, metriche e trace, e seguire i token"
    note: "Su 47.062 token in ingresso, 33.686 sono di un agente solo, chiamato due volte"
  - label: "Scoperta"
    value: "Il perché sta nel testo: l'agente degli avvisi riceveva il titolo del workshop, senza la sala"
    note: "Con la sala nella richiesta, le risposte sbagliate passano da 22 su 30 a zero"
  - label: "Costo"
    value: "Il testo pesa più di metà di una trace, e si taglia nel Collector"
    note: "Su mille richieste, da 78 a 15 MB, con le anomale tenute tutte"
openItems:
  - "Il caso è costruito e il guasto è messo apposta: le decisioni del modello vengono da richieste vere, con Claude Haiku 5.5"
  - "Le convenzioni GenAI di OpenTelemetry sono in stato development: alcuni nomi cambieranno"
  - "I byte delle trace sono calcolati sulle richieste registrate, non misurati su un Collector in funzione"
  - "La soglia di 10.000 token per riconoscere una chiamata anomala vale per questa demo: la propria si trova negli span delle chiamate sane"
  - "La conservazione, la terza leva sul costo, non è misurata"
openNote: "I confini delle misure, prima di riportarle su un sistema vero."
---

Un'utente, Giulia, chiede all'assistente di un evento a che ora è il suo workshop, Kubernetes da zero. L'assistente risponde con sicurezza: oggi alle 15:00, in sala B, nessun avviso. Il workshop è alle 14:00, e chi si fida arriva con un'ora di ritardo.

Nei log non c'è niente di strano. La richiesta è durata 19,6 secondi ed è finita con un 200, e la risposta sbagliata è stata pagata per intero, token per token.

![La domanda all'assistente dell'evento, la risposta con l'orario delle 15:00 sbagliato e senza avvisi, e accanto l'orario giusto, le 14:00](imgs/un-ora-di-ritardo.webp)

È il caso che ho portato il 28 novembre a [DevFest Alps](https://devfest.gdgtorino.it/), a Torino, nel talk [«Dove sono finiti i tuoi token?»](/talks/dove-sono-finiti-i-tuoi-token/). Le [slide sono in PDF](/files/talk-token-devfest-alps-2026.pdf), e il codice della demo con le richieste registrate è [su GitHub](https://github.com/monte97/dove-sono-finiti-i-tuoi-token-demo). Seguendo i token di quella risposta si trova dove sono stati spesi e dove la risposta si è rotta.

## Un sistema di agenti è un sistema distribuito

L'assistente ha cinque agenti, ognuno con un compito stretto:

- **coordina** riceve la domanda e decide chi chiamare;
- **programma** legge il programma dell'evento;
- **sale** sa in quale sala sta ogni sessione, e di solito lo interroga programma;
- **avvisi** legge la bacheca degli avvisi del giorno;
- **valida** ricontrolla la risposta prima che esca.

Il disegno è quello di un sistema a microservizi: coordina fa da gateway, chiama programma e avvisi in parallelo e compone la risposta. Ogni agente usa degli strumenti, cioè funzioni normali che leggono una fonte, e non tutto passa da un modello.

In un sistema a servizi, a parità di stato e di richiesta, la sequenza dei passi è la stessa: se ne guardo una, so com'è fatta la prossima. Qui coordina è un orchestratore con autonomia completa, che decide a ogni richiesta chi chiamare e cosa passargli. Ho fatto la stessa domanda trenta volte, e sono usciti 17 percorsi diversi.

![Diciassette riquadri, uno per percorso: chi ha chiamato chi nelle trenta richieste uguali, con quante volte è uscito ogni percorso e gli agenti chiamati insieme evidenziati](imgs/diciassette-alberi.webp)

Le cose che cambiano rispetto ai servizi sono quattro:

1. **Il percorso** lo sceglie un modello, a ogni richiesta.
2. **Il conto**: oltre alle macchine si pagano i token, i pezzi di testo che il modello legge e scrive. Più percorsi vuol dire più conti diversi per la stessa domanda.
3. **Il comportamento** sta anche nelle istruzioni scritte agli agenti, che nessun test di unità legge.
4. **L'errore**: un servizio che sbaglia lancia un'eccezione, un agente può dare una risposta sbagliata con un 200.

![Tabella servizi contro agenti: chi sceglie il percorso, cosa si paga, dove sta il comportamento e come si vede uno sbaglio](imgs/cosa-cambia-con-gli-agenti.webp)

Il sistema è scritto a mano in Python, con l'SDK di Anthropic e Claude Haiku 5.5, senza un framework di agenti. Con LangGraph o LangChain buona parte della strumentazione arriva già fatta, e i concetti restano gli stessi.

## OpenTelemetry dà un formato solo per agenti e servizi

> **Per approfondire**: come si strumenta un servizio con OpenTelemetry e si porta tutto su Grafana è nella [serie sull'osservabilità](/blog/verificare/observability/).

Tutto il talk poggia su [OpenTelemetry](https://opentelemetry.io/). Qui servono quattro pezzi:

- **l'SDK**, una libreria per linguaggio che produce log, metriche e trace dal codice;
- **OTLP**, il formato con cui l'SDK li spedisce, lo stesso per i tre segnali, con lo stesso identificativo di trace;
- **il [Collector](https://opentelemetry.io/docs/collector/)**, che riceve, elabora e inoltra i dati, a pipeline;
- **le [convenzioni GenAI](https://opentelemetry.io/docs/specs/semconv/gen-ai/)**, i nomi standard con il prefisso `gen_ai.` per operazione, agente, modello, token e strumento. Li capiscono il backend e il cruscotto, e li scrivono sia la nostra strumentazione sia quella di un agente di terze parti.

Nella demo i dati vanno a [Tempo](https://grafana.com/oss/tempo/) per le trace, [Loki](https://grafana.com/oss/loki/) per i log e [Prometheus](https://prometheus.io/) per le metriche, con [Grafana](https://grafana.com/oss/grafana/) davanti.

> **Per approfondire**: cosa scrive da solo l'SDK del modello, cosa si scrive a mano per agenti e strumenti, e come uno span trova il padre fra thread diversi è nell'[articolo su come si strumenta un sistema di agenti](/blog/verificare/observability/strumentare-agenti-opentelemetry/).

## Seguire i token, come in un servizio

Il primo passo lascia da parte il modello e tratta gli agenti come servizi. Le domande sono quelle di sempre: com'è andata una richiesta e quanto è costata, se è un comportamento normale o un caso, quali chiamate sono state fatte e dove è passato il tempo. Per ognuna c'è un segnale.

Si parte con meno informazioni del solito. Una API REST risponde con un codice che dice com'è andata: iscrivere qualcuno a un workshop pieno dà un 409. Un agente risponde con del testo, e la richiesta di Giulia è un 200 come tutte le altre. La fattura del fornitore, a fine mese, è un totale unico che mescola richieste giuste, sbagliate e prove: la risposta di Giulia è costata poco più di mezzo centesimo, e da lì in poi conviene contare in token.

### Il log: una riga per chiamata, con il suo conto

Ogni risposta del modello porta con sé quanti token ha letto e scritto: la prima chiamata di coordina, per Giulia, 1.066 in ingresso e 260 in uscita. Nel punto in cui l'agente riceve la risposta scrivo una riga di log con l'identificativo della richiesta, il nome dell'agente, il modello e i token, con i nomi delle convenzioni GenAI.

Filtrando per l'identificativo, la richiesta di Giulia diventa una tabella di 19 chiamate e 47.062 token in ingresso. Due righe spiccano: 16.321 e 16.324 token, entrambe di avvisi. Con le sue quattro chiamate avvisi ne ha consumati 33.686, il 72% dei token in ingresso di quella richiesta. Da una richiesta sola, però, non si capisce se è un comportamento normale.

### Le metriche: avvisi lavora una, due o tre volte

Le stesse cifre diventano due metriche. Un contatore somma i token dopo ogni chiamata al modello, con il nome dell'agente come attributo, e dice quanto ha consumato ognuno. Un istogramma registra a fine richiesta un valore per agente, i suoi token in quella richiesta, e conta quante richieste cadono in ogni fascia.

Su trenta ripetizioni della domanda di Giulia, il contatore dice che il 64% dei token, in ingresso e in uscita, va ad avvisi. L'istogramma dice com'è fatto quel consumo:

- 11 richieste fra 10.000 e 20.000 token;
- 18 fra 30.000 e 40.000;
- una fra 50.000 e 60.000;
- nessuna in mezzo.

I valori sono multipli: un giro di avvisi costa circa 17.000 token, e quello che cambia è quante volte lavora. Il campione è piccolo, ma sembra così. Chi lo fa lavorare due o tre volte, però, nel log e nelle metriche non c'è.

### La trace: lo stesso lavoro, pagato due volte

Nei microservizi la trace serve a ricostruire una sequenza che, sapendo com'è progettato il sistema, si poteva intuire. Con gli agenti la sequenza non la conosce nessuno prima di guardarla, e la trace serve di più.

Ogni chiamata al modello diventa uno span, scritto dall'SDK di Anthropic. Gli agenti e gli strumenti li apro io, ognuno con il suo span, con i nomi delle convenzioni: `invoke_agent` per un agente, `execute_tool` per uno strumento.

La trace di Giulia in Tempo mostra coordina che occupa tutto il flusso e lancia programma e avvisi in parallelo. Avvisi lavora una prima volta: 16.840 token. La risposta passa a valida, che richiama avvisi per ricontrollare: altri 16.846. Nessuna riga di codice dice di farlo: il comportamento emerge da quello che coordina e valida decidono, e succede in 19 richieste su 30.

### La correlazione: 400 avvisi letti senza filtro

Lo stesso identificativo di trace sta su tutti e tre i segnali. Il valore registrato nell'istogramma porta con sé la trace da cui viene (un exemplar), ogni span eredita la trace dal padre, e l'handler di OpenTelemetry la scrive su ogni riga di log. Nessuna di queste correlazioni è scritta nell'applicazione.

Dallo span dello strumento di avvisi, un clic porta alla sua riga di log: 40 pagine, 400 avvisi, nessun filtro. Lo strumento legge tutta la bacheca del giorno, ed ecco dove vanno i sedicimila token. Dopo 400 avvisi, la risposta di avvisi è «Nessun avviso.», e la risposta a Giulia resta sbagliata.

Gli strumenti dei servizi hanno risposto alle domande dei servizi: 47.062 token, avvisi al 64%, chiamato due volte, 400 avvisi letti. Da qui non si vede il motivo per cui avvisi non ha trovato l'avviso giusto.

## Il perché sta nel testo

Le domande nuove sono tutte dentro un agente: cosa ha letto, cosa gli hanno restituito gli strumenti, cosa gli ha chiesto l'agente che l'ha chiamato, e se nel suo contesto c'era quello che serviva per decidere.

Avvisi è fatto di istruzioni e di uno strumento. Le istruzioni sono poche righe: riporta gli avvisi che riguardano quello che ti è stato chiesto, al massimo tre righe, senza supposizioni. Lo strumento, `leggi_avvisi`, restituisce tutti gli avvisi di oggi. Il modello lavora a giri: legge istruzioni e messaggi, decide se rispondere o chiamare uno strumento, e a ogni giro gli si rimanda tutto. Il log dice che ha letto 16.321 token, e non dice quali.

### Il testo si accende con un flag, spento di default

Di default la telemetria della chiamata al modello porta solo i metadati: modello, token, motivo di fine. Con il testo acceso, nello stesso span arrivano anche le istruzioni, tutti i messaggi letti e tutto quello che il modello ha scritto, ragionamento compreso.

Il testo è spento di default per una ragione precisa: dentro c'è quello che scrivono gli utenti, email comprese, e chi lo accende decide cosa mascherare. Con l'SDK di Anthropic è un'opzione del client, `content_mode`, da `metadata_only` a `content`. Le librerie di OpenTelemetry per gli altri fornitori hanno una variabile d'ambiente.

Lo span di avvisi diventa così leggibile per intero. Il testo lo scrive l'SDK, copiando quello che parte verso il modello (le istruzioni, la richiesta di coordina, il risultato dello strumento che il ciclo dell'agente rimette nei messaggi) e quello che torna. I 16.321 token sono la richiesta di coordina e i 400 avvisi.

### Il filtro era la domanda

Avvisi ha ricevuto una richiesta di quattro parole: «workshop Kubernetes da zero». Solo il titolo. Nessuno dei 400 avvisi nomina il workshop, e le istruzioni chiedono di riportare solo quello che riguarda la richiesta: «Nessun avviso.».

Nel ragionamento si vede cosa ha scartato. I candidati più vicini sono tre tavoli riservati al gruppo Cloud Native, e collegarli al workshop, scrive il modello, sarebbe una supposizione. L'avviso giusto è il 226°: la sala B chiude alle 15:00, e le sessioni del pomeriggio in sala B iniziano un'ora prima. Parla della sala, e per collegarlo al workshop bisogna sapere che il workshop è in sala B.

Avvisi la sala non la sapeva, perché il suo compito è stretto per progetto.

### La sala è arrivata dopo la risposta di avvisi

La trace con il testo acceso mostra, per ogni agente, cosa ha ricevuto e cosa ha risposto:

1. a 2,25 secondi coordina chiama insieme programma e avvisi;
2. a programma chiede giorno, ora e sala; ad avvisi chiede solo il titolo, perché la sala ancora non ce l'ha;
3. a 6,2 secondi avvisi risponde «Nessun avviso.»;
4. a 8,8 secondi programma restituisce la sala B, quando avvisi ha già risposto.

Chi sapeva la sala non aveva l'avviso, e chi aveva l'avviso non sapeva la sala. Ogni agente, preso da solo, ha fatto il suo lavoro: il 14:00 si è perso nel messaggio fra coordina e avvisi.

### La correzione: da 22 risposte sbagliate a zero

La correzione ha due parti:

1. nelle istruzioni di coordina, quando conosce la sala, chiede ad avvisi le comunicazioni su quella sala;
2. lo strumento `leggi_avvisi` vuole la sala, e restituisce tutto quello che la riguarda, anche quando non nomina la sessione chiesta.

Avvisi resta un agente stretto, che legge solo avvisi. Su trenta ripetizioni, le risposte sbagliate passano da 22 a zero.

## Quanto costa vederlo

### Il testo pesa più di metà di una trace

Ogni passo ha aggiunto dati. Una richiesta sana pesa, in byte di span:

- 25 KB con la sola strumentazione dell'SDK;
- 31 KB con gli agenti;
- 42 KB con gli strumenti e quello che hanno letto;
- 72 KB con il testo acceso.

Il testo da solo vale 39 KB su 72, più di metà. Mille richieste sane fanno 72 MB, e la richiesta di Giulia, con il guasto, arriva a 206 KB: lo stesso errore che gonfia i token gonfia anche le trace.

### Due leve nel Collector

Le leve per ridurre sono quelle dei servizi (campionare, togliere quello che nessuno guarda, tenere meno a lungo i dati sani), e si tirano tutte nello stesso posto, il Collector. Il Collector della demo ha due pipeline per le trace, che ricevono le stesse trace:

- **le anomale**, cioè le trace con una chiamata al modello sopra i 10.000 token in ingresso, restano tutte, con il testo. La chiamata di avvisi per Giulia ne ha 16.321, e una chiamata sana non arriva a 3.100;
- **tutte le altre** passano senza testo, e se ne tiene una su cinque.

La soglia sui token è un'euristica, che prende questo guasto e lascia fuori le anomalie leggere. Anomala si può decidere anche con un flag messo dall'applicazione o da un agente dedicato. Il taglio del testo nel Collector fa risparmiare storage, mentre la rete resta com'è, perché l'applicazione il testo lo manda comunque.

I conti dei token non cambiano: vengono dalle metriche, che l'applicazione manda per ogni richiesta, mentre il campionamento lavora sulle trace, dopo. Va tenuto d'occhio quante trace il Collector scarta, perché un taglio sbagliato non manda nessun avviso.

### Su mille richieste, l'80% di byte in meno

Su mille richieste, cinquanta delle quali con una chiamata anomala, i byte delle trace calcolati sulle richieste registrate sono:

- senza ottimizzazioni pesano 78 MB, più dei 72 delle sole sane perché le anomale pesano di più;
- con il testo solo sulle anomale, 41 MB;
- tenendo una su cinque delle altre, 23 MB;
- con le due leve insieme, 15 MB, l'80% in meno, e le anomale ci sono tutte, con il testo.

> **Per approfondire**: tail sampling e conservazione dei dati, con le stime di costo su un sistema a servizi, sono nell'[articolo su OpenTelemetry in produzione](/blog/verificare/observability/05-management/).

## Gli strumenti dei servizi bastano, e il testo si paga

Un sistema di agenti è un sistema distribuito, e quello che si sa sull'osservabilità dei servizi vale ancora. I token sono il filo: dicono chi ha lavorato, quanto e quante volte, e da lì è partita la ricerca. Log, metriche e trace hanno trovato dove si spendeva, e il testo ha spiegato perché la risposta era sbagliata.

La domanda in più è quanto si vuole pagare per vedere. Il testo è il segnale che spiega, e anche quello che pesa e che porta i dati degli utenti: si accende dove serve, e il resto si campiona. Per chi deve rispondere del budget, la stessa configurazione che fa vedere l'errore taglia, nella stima sulle richieste registrate, l'80% dei byte delle trace, senza perdere le richieste da cui si capisce cosa è andato storto.

Per cominciare su un sistema proprio bastano tre cose: una riga di log per ogni chiamata al modello, con l'identificativo della richiesta e i token; un istogramma dei token per agente; e una trace in cui gli agenti si vedono come span. Le richieste da guardare con il testo acceso saranno quelle che l'istogramma mette fuori posto.
