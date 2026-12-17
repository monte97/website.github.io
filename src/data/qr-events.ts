export type QrEventLink = {
  label: string;
  href: string;
};

export type QrEvent = {
  slug: string;    // path: /qr/<slug>
  title: string;   // titolo mostrato nella card, es. "DevRomagna 2025"
  links: QrEventLink[];
};

export const qrEvents: QrEvent[] = [
  {
    slug: 'working-software-2026',
    title: 'Working Software Conference 2026',
    links: [
      { label: 'Slide e materiale del talk', href: 'https://github.com/monte97/mutation-testing-ws2026-slides' },
    ],
  },
  {
    slug: 'devsecops-day-2026',
    title: 'DevSecOps Day 2026',
    links: [
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/oltre-i-ruoli-openfga/' },
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-openfga-devsecopsday-2026.pdf' },
    ],
  },
  {
    slug: 'devfest-milano-2026',
    title: 'DevFest Milano 2026',
    links: [
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/incidente-non-parla-promql/' },
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-promql-devfest-milano-2026.pdf' },
      { label: 'Il codice della demo', href: 'https://github.com/monte97/observability-agent-lab' },
    ],
  },
  {
    slug: 'linux-day-prato-2026',
    title: 'Linux Day Prato 2026',
    links: [
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/waf-open-source-coraza-caddy/' },
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-waf-linux-day-prato-2026.pdf' },
      { label: 'La demo, le misure e le fonti', href: 'https://github.com/monte97/waf-open-source-coraza-caddy' },
    ],
  },
  {
    slug: 'mlopsday-2026',
    title: 'mlopsday 2026',
    links: [
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-moe-streaming-mlopsday-2026.pdf' },
      { label: 'Slide, fonti e numeri', href: 'https://github.com/monte97/mlopsday-2026-moe-streaming' },
    ],
  },
  {
    slug: 'modena-full-stack-2026',
    title: 'Modena Full Stack',
    links: [
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/dove-sono-finiti-i-tuoi-token-modena/' },
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-token-modena-full-stack-2026.pdf' },
      { label: 'Il codice della demo', href: 'https://github.com/monte97/dove-sono-finiti-i-tuoi-token-demo' },
    ],
  },
  {
    slug: 'devfest-alps-2026',
    title: 'DevFest Alps 2026',
    links: [
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/dove-sono-finiti-i-tuoi-token/' },
      { label: 'Slide (PDF)', href: 'https://montelli.dev/files/talk-token-devfest-alps-2026.pdf' },
      { label: 'Il codice della demo', href: 'https://github.com/monte97/dove-sono-finiti-i-tuoi-token-demo' },
    ],
  },
  {
    slug: 'devfest-bari-2026',
    title: 'DevFest Bari 2026',
    links: [
      { label: 'Le slide (PDF)', href: 'https://montelli.dev/files/talk-mutation-devfest-bari-2026.pdf' },
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/mutation-testing-devfest-bari-2026/' },
      { label: 'L’articolo', href: 'https://montelli.dev/blog/verificare/testing/mutation-testing-oltre-la-coverage/' },
      { label: 'La demo con l’agente', href: 'https://github.com/monte97/stryker-net-copilot/tree/demo-bari-agente/bari-agente' },
      { label: 'Il codice della demo', href: 'https://github.com/monte97/stryker-net-copilot' },
    ],
  },
  {
    slug: 'dotnet-conference-2026',
    title: '.NET Conference 2026',
    links: [
      { label: 'Le slide (PDF)', href: 'https://montelli.dev/files/talk-stryker-dotnet-conference-2026.pdf' },
      { label: 'Il video del talk', href: 'https://www.improove.tech/videos/5963/I-tuoi-test-controllano-davvero-qualcosa-Migliorarli-con-Stryker-NET-e-Copilot' },
      { label: 'Il talk su montelli.dev', href: 'https://montelli.dev/talks/test-stryker-net-copilot/' },
      { label: 'Il codice della demo', href: 'https://github.com/monte97/stryker-net-copilot' },
    ],
  },
];
