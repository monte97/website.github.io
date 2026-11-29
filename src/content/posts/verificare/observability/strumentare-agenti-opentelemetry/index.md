---
title: "Strumentare un sistema di agenti con OpenTelemetry: cosa scrive l'SDK e cosa scrivete voi"
seoTitle: "Strumentare agenti AI con OpenTelemetry"
date: 2026-12-07T07:40:00.000Z
description: "I pezzi di OpenTelemetry, cosa scrive il client del modello, gli span di agenti e strumenti, il contesto fra thread, i token come metriche e il testo."
pillar: verificare
category: observability
mode: how-to
tags:
  - Observability
  - OpenTelemetry
  - AI Agents
  - GenAI
  - Python
lang: it
draft: true
reviewed: machine
summary:
  - label: "Problema"
    value: "La strumentazione del client del modello dà uno span per chiamata, e nessuno dice quale agente l'ha fatta"
    note: "Agenti, strumenti e passaggi fra agenti restano da scrivere a mano"
  - label: "Pezzi"
    value: "Una risorsa, tre provider, un processore e un exporter per segnale"
    note: "L'API è quella che il codice chiama, l'SDK decide cosa succede ai dati"
  - label: "Agenti"
    value: "Tre nomi delle convenzioni GenAI: invoke_workflow, invoke_agent, execute_tool"
    note: "Un agente chiamato da un altro è un execute_tool del chiamante con dentro l'invoke_agent del chiamato"
  - label: "Testo"
    value: "Istruzioni e messaggi negli span solo con un flag, spento di default"
    note: "Prima di accenderlo serve una maschera per i dati degli utenti"
openItems:
  - "Le convenzioni GenAI sono in stato development: i nomi possono cambiare da una versione all'altra"
  - "L'SDK di Anthropic usa le convenzioni a metà: lo span si chiama anthropic.messages.create e il motivo di fine sta in anthropic.message.stop_reason"
  - "Il nome dell'agente sulle metriche dei token lo aggiungo io: le convenzioni non lo prevedono"
  - "L'istogramma dei token per agente ha un nome mio, assistente.agente.token: non è un nome delle convenzioni"
  - "Gli esempi sono in Python: in altri linguaggi i nomi delle classi cambiano, i pezzi restano gli stessi"
openNote: "Quello che lo standard non fissa ancora, e quello che ho deciso io."
---

Un agente è in produzione, e la strumentazione del client del modello è accesa. In [Tempo](https://grafana.com/oss/tempo/) compare uno span per ogni chiamata al modello, con il modello usato e i token letti e scritti. Una richiesta ne ha diciannove. Quale agente le ha fatte? Quale strumento ha letto i dati? Chi ha chiesto a chi?

Nessuno di quegli span lo dice. Lo span della chiamata al modello lo scrive la libreria, e la libreria non sa niente degli agenti: per lei esistono solo messaggi in partenza e risposte in arrivo. Il resto del grafo va scritto a mano, con pochi nomi presi dalle convenzioni GenAI di [OpenTelemetry](https://opentelemetry.io/).

Gli esempi vengono dalla [demo del talk «Dove sono finiti i tuoi token?»](https://github.com/monte97/dove-sono-finiti-i-tuoi-token-demo): un assistente a cinque agenti in Python, con l'SDK di Anthropic e senza framework, così ogni span è visibile nel codice. Con LangGraph o LangChain buona parte arriva già fatta, e i pezzi sono gli stessi.

> **Per approfondire**: il caso della demo, un orario sbagliato con un 200, e come lo si trova seguendo i token è nell'[articolo sul talk di DevFest Alps](/blog/verificare/observability/dove-sono-finiti-i-tuoi-token/).

## I pezzi della strumentazione hanno un nome preciso

Strumentare vuol dire far uscire dal codice tre segnali (trace, metriche e log) in una forma che un backend sa leggere. In OpenTelemetry il lavoro è diviso fra pezzi con un compito ciascuno:

- **L'API** (`opentelemetry-api`) è quello che il codice chiama: apri uno span, aggiungi un valore a un contatore. Da sola non fa niente: senza un SDK configurato, ogni chiamata è un'operazione vuota.
- **L'SDK** (`opentelemetry-sdk`) implementa l'API e decide cosa succede ai dati. Si configura una volta per processo, all'avvio.
- **La risorsa** (`Resource`) descrive chi produce i dati: `service.name`, `service.version`. Si attacca a tutti i segnali, ed è quello che in Grafana permette di filtrare per servizio e versione.
- **Il provider** (`TracerProvider`, `MeterProvider`, `LoggerProvider`) è il punto di configurazione di un segnale: tiene la risorsa e la catena di cosa fare con i dati. Da lui si ottengono il tracer, il meter e il logger.
- **Il processore** decide quando e come un dato finito va avanti: subito, uno alla volta, oppure a lotti (`BatchSpanProcessor`), che è quello da usare in produzione. Un processore può anche cambiare i dati prima che escano, passando avanti una copia modificata dello span.
- **L'exporter** decide dove vanno. Con OTLP, il formato di OpenTelemetry, la destinazione è di solito un [Collector](https://opentelemetry.io/docs/collector/), che li smista ai backend.
- **Le convenzioni semantiche** fissano i nomi: come si chiama uno span, quali attributi porta. Per i modelli e gli agenti sono le [convenzioni GenAI](https://opentelemetry.io/docs/specs/semconv/gen-ai/), con il prefisso `gen_ai.`.

Quanto codice si scrive dipende dalla differenza fra due tipi di strumentazione. La **strumentazione automatica** è quella che una libreria fa da sola: il client HTTP, il driver del database, il client del modello creano span senza che il codice dell'applicazione cambi. La **strumentazione manuale** è quella che si scrive, per le cose che solo l'applicazione conosce. In un sistema di agenti, gli agenti stessi sono fra queste.

## Una risorsa, tre provider

La configurazione delle trace, nella demo, sta in poche righe:

```python
# osservare_a_strati/osservabilita/tracce.py (ridotto)
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

RISORSA = Resource.create({"service.name": "osservare-a-strati", "service.version": "2026-11-05"})

provider = TracerProvider(resource=RISORSA)
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=url)))
tracer = provider.get_tracer("osservare-a-strati")
```

> **Nota**: gli estratti sono ridotti. Le funzioni di appoggio della demo, come `processore_otlp(url)` o `tracer(n)`, che accende il tracer solo dallo strato `n` in su, sono sciolte nelle righe che fanno il lavoro, e alcuni nomi sono semplificati. Il codice intero è nel repository.

Le metriche e i log ripetono lo schema con la stessa risorsa. Le metriche hanno un lettore che le esporta a intervalli, perché un contatore non ha un momento in cui «finisce»:

```python
# osservare_a_strati/osservabilita/metriche.py (ridotto)
lettore = PeriodicExportingMetricReader(OTLPMetricExporter(endpoint=url_metriche), export_interval_millis=5000)
provider_metriche = MeterProvider(resource=RISORSA, metric_readers=[lettore])
misura = provider_metriche.get_meter("osservare-a-strati")
```

Per i log non serve cambiare il modo in cui l'applicazione li scrive. Un handler collega il `logging` di Python al `LoggerProvider`, e ogni riga esce via OTLP con il `trace_id` e lo `span_id` dello span in corso:

```python
# osservare_a_strati/osservabilita/log.py (ridotto)
provider_log = LoggerProvider(resource=RISORSA)
provider_log.add_log_record_processor(BatchLogRecordProcessor(OTLPLogExporter(endpoint=url_log)))
logging.getLogger("osservare-a-strati").addHandler(LoggingHandler(logger_provider=provider_log))
```

La demo passa il provider esplicitamente a chi lo usa. Il modo più comune è registrarlo come globale con `trace.set_tracer_provider(provider)`, e da lì ogni libreria strumentata lo trova da sola.

## Il client del modello scrive uno span per chiamata

L'SDK di Anthropic ha la strumentazione dentro il client. Si accende con un'opzione:

```python
# osservare_a_strati/osservabilita/client.py
anthropic.Anthropic(open_telemetry={"tracer_provider": provider,
                                    "traces": {"content_mode": "metadata_only"}})
```

Da lì ogni chiamata al modello diventa uno span `anthropic.messages.create`, con il modello, i token in ingresso e in uscita e il motivo per cui il modello si è fermato: una risposta, oppure la richiesta di chiamare uno strumento.

Per OpenAI e Google la strada è una libreria di strumentazione di OpenTelemetry, che si installa accanto al client e fa lo stesso lavoro. Le librerie per i framework, come [OpenInference](https://github.com/Arize-ai/openinference) o [OpenLLMetry](https://github.com/traceloop/openllmetry), aggiungono anche gli span degli agenti e degli strumenti che il framework conosce.

> **Nota**: nella versione 1.15.0 dell'SDK di Anthropic, verificata il 5/11/2026, il contenuto dei messaggi esce solo come attributi di span. L'SDK non emette eventi, log né metriche: le metriche dei token, nella demo, le scrive l'applicazione.

## Workflow, agenti e strumenti si scrivono a mano

Le convenzioni GenAI danno i nomi per tre livelli, e ognuno è uno span aperto a mano:

- **`invoke_workflow`** è la richiesta intera, la radice della trace;
- **`invoke_agent`** è un agente al lavoro, con dentro le sue chiamate al modello;
- **`execute_tool`** è uno strumento eseguito, con i suoi argomenti e il suo risultato.

L'agente è un ciclo: chiama il modello, esegue gli strumenti che il modello chiede, gli rimanda i risultati, finché il modello risponde. Lo span dell'agente lo avvolge per intero, così le chiamate al modello fatte dall'SDK ci finiscono dentro come figli:

```python
# osservare_a_strati/agenti/ciclo.py (ridotto)
def agente(client, nome, istruzioni, richiesta, stato, strumenti):
    with tracer.start_as_current_span(f"invoke_agent {nome}") as span:
        span.set_attributes({"gen_ai.operation.name": "invoke_agent",
                             "gen_ai.agent.name": nome,
                             "gen_ai.request.model": MODEL})
        return ciclo(client, nome, istruzioni, richiesta, stato, strumenti)
```

Lo strumento porta argomenti e risultato. Gli argomenti li sceglie il modello, guidato dalla descrizione di ogni argomento, e un comportamento strano spesso nasce lì:

```python
# osservare_a_strati/agenti/ciclo.py (ridotto)
with tracer.start_as_current_span(f"execute_tool {nome}") as span:
    span.set_attributes({"gen_ai.operation.name": "execute_tool",
                         "gen_ai.tool.name": nome,
                         "gen_ai.tool.call.id": id_chiamata,
                         "gen_ai.tool.call.arguments": json.dumps(argomenti, ensure_ascii=False)})
    risultato = leggi_dato(nome, argomenti, stato)
    span.set_attribute("gen_ai.tool.call.result", risultato)
```

Argomenti e risultato sono attributi opzionali nelle convenzioni, perché possono contenere dati sensibili: vanno trattati come il testo dei messaggi.

### Un agente chiamato da un altro

Quando coordina chiama avvisi, per il modello di coordina avvisi è uno strumento come gli altri. Le convenzioni lo scrivono così: uno span `execute_tool avvisi` del chiamante, con `gen_ai.agent.name` del chiamante, `gen_ai.transfer.mode` a `return_to_caller` e `gen_ai.transfer.target.name` con il nome del chiamato. Dentro, lo span `invoke_agent avvisi`.

Senza questo arco, la trace mostra gli agenti ma non chi ha chiamato chi. Nella demo è l'arco che rivela un agente chiamato due volte per la stessa richiesta.

### Gli attributi che lo standard non ha

Quello che un'applicazione sa di sé non sta in nessuna convenzione: quante pagine ha letto lo strumento, con quale filtro, da quale fonte. La demo li scrive con un prefisso proprio, `avvisi.pagine`, `avvisi.filtro`, `programma.pubblicato_il`, così non si confondono con i nomi standard e non collidono con quelli che arriveranno.

## Il contesto è il modo in cui uno span trova il padre

`start_as_current_span` apre uno span e lo rende lo span corrente: ogni span aperto dopo, nello stesso flusso di esecuzione, diventa suo figlio. In Python il contesto corrente vive in una variabile di contesto, e nei sistemi di agenti il parallelismo la perde facilmente.

Quando il modello chiede più strumenti nello stesso giro, la demo li esegue in parallelo, un thread per chiamata. Un thread di un `ThreadPoolExecutor` parte senza il contesto di chi lo lancia, e gli span che apre diventano radici di trace nuove: i due rami paralleli spariscono dalla trace della richiesta. Il contesto va copiato a mano:

```python
# osservare_a_strati/agenti/ciclo.py (ridotto)
with ThreadPoolExecutor(max_workers=len(chiamate)) as pool:
    lavori = []
    for c in chiamate:
        ctx = contextvars.copy_context()  # il thread parte dal contesto di chi lo lancia
        lavori.append(pool.submit(ctx.run, esegui_strumento, client, nome, c.name, c.id, c.input, stato))
```

Fra processi diversi, con agenti che sono servizi separati, il contesto viaggia nell'header `traceparent` del [trace context W3C](https://www.w3.org/TR/trace-context/). Se i client e i server HTTP sono strumentati, lo scrivono e lo leggono da soli.

## I token sono metriche, con il nome dell'agente

Ogni risposta del modello porta il suo conto (`usage`). La demo lo trasforma in due contatori con i nomi delle convenzioni, `gen_ai.client.inference.usage.input_tokens` e `gen_ai.client.inference.usage.output_tokens`, con unità `{token}`:

```python
# osservare_a_strati/agenti/ciclo.py (ridotto)
attributi = {"gen_ai.operation.name": "chat", "gen_ai.provider.name": "anthropic",
             "gen_ai.token.modality": "text", "gen_ai.request.model": MODEL, "gen_ai.response.model": r.model,
             "gen_ai.agent.name": nome}
ingresso = u.input_tokens + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0)
TOKEN_IN.add(ingresso, attributi)
TOKEN_OUT.add(u.output_tokens, attributi)
```

Due dettagli contano:

- **La cache**: Anthropic mette in `input_tokens` solo i token dopo l'ultimo punto di cache, e il totale in ingresso è la somma dei tre campi. OpenAI li conta già dentro. Sommare i campi sbagliati sottostima il conto senza avvisare.
- **Il nome dell'agente** fra gli attributi della metrica è una mia aggiunta: le convenzioni non lo prevedono, e senza non si sa chi spende.

A fine richiesta, la demo registra anche un istogramma, con un nome suo (`assistente.agente.token`) perché le convenzioni non ne hanno uno per agente, e un valore per agente: i suoi token in quella richiesta, con confini scelti da 2.000 a 100.000 token.

Il contatore dice quanto ha speso ogni agente; l'istogramma dice com'è fatto il consumo, per esempio se un agente lavora una, due o tre volte.

Siccome la misura avviene dentro lo span della richiesta, ogni valore porta con sé la trace da cui viene (un exemplar), e dal grafico si apre la trace. Due condizioni: l'SDK di Python attacca l'exemplar solo se lo span è campionato, e Prometheus lo conserva solo con `--enable-feature=exemplar-storage`.

Le metriche passano tutte: il campionamento delle trace, che avviene dopo, non tocca i conti.

## Il testo si accende con un flag, e si maschera prima

Con `content_mode` a `content`, lo span della chiamata al modello porta anche il testo: `gen_ai.system_instructions` per le istruzioni, `gen_ai.input.messages` per tutto quello che il modello ha letto, compresi i risultati degli strumenti, e `gen_ai.output.messages` per quello che ha scritto. Per le librerie di OpenTelemetry degli altri fornitori l'interruttore è la variabile d'ambiente `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT`.

Il testo è il segnale che spiega perché un agente ha deciso una cosa, ed è spento di default per due ragioni:

- **I dati degli utenti**: dentro c'è quello che scrivono, email comprese.
- **Il peso**: nella demo vale più di metà dei byte di una trace.

Per la prima, un processore di span può riscrivere gli attributi prima che lo span lasci il processo. La demo ne ha uno che sostituisce le email con `[email]`, anche dentro i JSON dei messaggi:

```python
# osservare_a_strati/osservabilita/tracce.py (ridotto)
class MascheraEmail(SpanProcessor):
    def __init__(self, prossimo: SpanProcessor):
        self.prossimo = prossimo

    def on_end(self, span: ReadableSpan):
        pulito = {k: senza_email(v) for k, v in span.attributes.items()}
        self.prossimo.on_end(ReadableSpan(name=span.name, context=span.context, parent=span.parent,
                                          resource=span.resource, attributes=pulito,
                                          # ...gli altri campi dello span, copiati com'erano
                                          ))
```

Avvolge il processore che esporta, quindi niente esce senza passare da lì. Per il peso la leva è il Collector: il testo si tiene sulle trace anomale e si toglie dalle altre.

> **Per approfondire**: quanto pesa il testo e come il Collector lo tiene solo sulle trace anomale, con le misure su mille richieste, è nell'[articolo sul talk di DevFest Alps](/blog/verificare/observability/dove-sono-finiti-i-tuoi-token/#quanto-costa-vederlo).

## Si accende a strati, una domanda per volta

La demo accende la strumentazione a strati, e ogni strato contiene i precedenti. È anche un ordine ragionevole per un sistema vero, perché ogni passo costa poche righe e risponde a una domanda in più:

1. **Una riga di log per chiamata al modello**, con l'identificativo della richiesta, l'agente e i token. Risponde a quanto è costata una richiesta, senza OpenTelemetry.
2. **Le metriche dei token e la strumentazione del client**: chi spende, e se è un comportamento normale.
3. **Gli span di workflow e agenti, e il contesto fra i thread**: chi ha chiamato chi.
4. **Lo span dello strumento e i log correlati**: cosa ha letto ogni strumento, e la riga di log da cui partire.
5. **Gli attributi dei dati letti**: da dove viene un dato, e quanto ne è arrivato.
6. **Il testo**, con la maschera e una regola nel Collector su dove tenerlo.

Ogni riga che esiste solo per osservare, nella demo, è marcata con il suo strato, e `strati righe` le conta: si vede quanto codice costa ogni domanda prima di decidere se farsela. È anche la risposta da dare a chi chiede quanto costa osservare gli agenti: ogni strato costa righe di codice e byte di telemetria, e si accende quando la domanda che risolve vale quel costo.
