// 15 product cover designs (SVG) — one per seeded product.
// Each: gradient background, category chip, product name, decorative motif.
// Uploaded to ImgBB by .tmp-seed-products.mjs; this file is data + helper only.

export const COVERS = [
  {
    key: 'aurora-landing',
    bg: ['#0f172a', '#22d3ee'],
    accent: '#a5f3fc',
    chip: 'WEBSITE TEMPLATE',
    title: ['Aurora', 'Landing Page'],
    motif: 'waves',
  },
  {
    key: 'nebula-dashboard',
    bg: ['#1e1b4b', '#9333ea'],
    accent: '#e9d5ff',
    chip: 'UI KIT',
    title: ['Nebula', 'Dashboard UI Kit'],
    motif: 'cards',
  },
  {
    key: 'devboard-mern',
    bg: ['#052e16', '#22c55e'],
    accent: '#bbf7d0',
    chip: 'SOURCE CODE',
    title: ['DevBoard', 'Task Manager'],
    motif: 'kanban',
  },
  {
    key: 'gradient-social',
    bg: ['#9d174d', '#f59e0b'],
    accent: '#fff7ed',
    chip: 'GRAPHICS',
    title: ['Gradient Social', 'Media Pack V3'],
    motif: 'grid',
  },
  {
    key: 'flat-people',
    bg: ['#1e3a8a', '#38bdf8'],
    accent: '#eff6ff',
    chip: 'ILLUSTRATIONS',
    title: ['Flat People', 'Illustration Set'],
    motif: 'dots',
  },
  {
    key: 'freelance-ebook',
    bg: ['#3f2206', '#f97316'],
    accent: '#ffedd5',
    chip: 'E-BOOK',
    title: ['Freelance', "Designer's Playbook"],
    motif: 'pages',
  },
  {
    key: 'pitchflow-deck',
    bg: ['#0c4a6e', '#38bdf8'],
    accent: '#f0f9ff',
    chip: 'PRESENTATION',
    title: ['PitchFlow', 'Startup Deck Kit'],
    motif: 'chart',
  },
  {
    key: 'linearix-icons',
    bg: ['#111827', '#6b7280'],
    accent: '#f9fafb',
    chip: 'ICONS',
    title: ['Linearix', '500 Line Icons'],
    motif: 'icons',
  },
  {
    key: 'groteskly-font',
    bg: ['#2e1065', '#ec4899'],
    accent: '#fce7f3',
    chip: 'FONTS',
    title: ['Groteskly', 'Display Family'],
    motif: 'letters',
  },
  {
    key: 'nordic-photos',
    bg: ['#164e63', '#67e8f9'],
    accent: '#ecfeff',
    chip: 'PHOTOS',
    title: ['Nordic', 'Workspace Photos'],
    motif: 'frames',
  },
  {
    key: 'ae-intro-pack',
    bg: ['#3b0764', '#f43f5e'],
    accent: '#ffe4e6',
    chip: 'OTHER',
    title: ['Motion Intro', 'Pack for AE'],
    motif: 'rings',
  },
  {
    key: 'boutique-woo',
    bg: ['#3f0f2e', '#fb7185'],
    accent: '#ffe4e6',
    chip: 'WEBSITE TEMPLATE',
    title: ['Boutique', 'WooCommerce Theme'],
    motif: 'waves',
  },
  {
    key: 'fintrack-mobile',
    bg: ['#022c22', '#34d399'],
    accent: '#d1fae5',
    chip: 'UI KIT',
    title: ['FinTrack', 'Banking UI Kit'],
    motif: 'cards',
  },
  {
    key: 'blogpress-next',
    bg: ['#1e293b', '#38bdf8'],
    accent: '#f1f5f9',
    chip: 'SOURCE CODE',
    title: ['BlogPress', 'Headless Starter'],
    motif: 'kanban',
  },
  {
    key: 'retro-badges',
    bg: ['#431407', '#f59e0b'],
    accent: '#fef3c7',
    chip: 'GRAPHICS',
    title: ['Retro Badge', '& Emblem Creator'],
    motif: 'rings',
  },
];

function motifSvg(motif, accent) {
  const a = accent;
  switch (motif) {
    case 'waves':
      return `<path d="M0 470 Q300 410 600 470 T1200 470 V675 H0 Z" fill="${a}" opacity="0.18"/>
              <path d="M0 520 Q300 460 600 520 T1200 520 V675 H0 Z" fill="${a}" opacity="0.14"/>`;
    case 'cards':
      return `<rect x="700" y="330" width="260" height="170" rx="14" fill="${a}" opacity="0.22"/>
              <rect x="760" y="380" width="260" height="170" rx="14" fill="${a}" opacity="0.30"/>
              <rect x="820" y="430" width="260" height="170" rx="14" fill="${a}" opacity="0.38"/>`;
    case 'kanban':
      return `<rect x="700" y="320" width="130" height="230" rx="12" fill="${a}" opacity="0.22"/>
              <rect x="850" y="360" width="130" height="230" rx="12" fill="${a}" opacity="0.30"/>
              <rect x="1000" y="320" width="130" height="230" rx="12" fill="${a}" opacity="0.22"/>`;
    case 'grid':
      return `<rect x="760" y="330" width="140" height="140" rx="16" fill="${a}" opacity="0.25"/>
              <rect x="930" y="330" width="140" height="140" rx="70" fill="${a}" opacity="0.30"/>
              <rect x="760" y="500" width="140" height="140" rx="70" fill="${a}" opacity="0.30"/>
              <rect x="930" y="500" width="140" height="140" rx="16" fill="${a}" opacity="0.25"/>`;
    case 'dots':
      return `<circle cx="820" cy="380" r="55" fill="${a}" opacity="0.30"/>
              <circle cx="960" cy="450" r="75" fill="${a}" opacity="0.22"/>
              <circle cx="1070" cy="360" r="40" fill="${a}" opacity="0.38"/>
              <circle cx="880" cy="560" r="48" fill="${a}" opacity="0.26"/>`;
    case 'pages':
      return `<rect x="820" y="320" width="240" height="300" rx="10" fill="${a}" opacity="0.25" transform="rotate(-8 940 470)"/>
              <rect x="860" y="330" width="240" height="300" rx="10" fill="${a}" opacity="0.35" transform="rotate(6 980 480)"/>`;
    case 'chart':
      return `<rect x="760" y="520" width="70" height="110" rx="8" fill="${a}" opacity="0.35"/>
              <rect x="860" y="450" width="70" height="180" rx="8" fill="${a}" opacity="0.28"/>
              <rect x="960" y="380" width="70" height="250" rx="8" fill="${a}" opacity="0.40"/>
              <rect x="1060" y="320" width="70" height="310" rx="8" fill="${a}" opacity="0.30"/>`;
    case 'icons':
      return `<g stroke="${a}" stroke-width="14" fill="none" opacity="0.45">
              <rect x="770" y="350" width="110" height="110" rx="24"/>
              <circle cx="990" cy="405" r="58"/>
              <path d="M1090 470 l60 -100 l60 100 z"/>
              <rect x="800" y="520" width="110" height="110" rx="55"/>
              <path d="M970 540 h120 v70 h-120 z"/></g>`;
    case 'letters':
      return `<text x="950" y="560" font-family="Georgia, serif" font-size="300" font-weight="bold" fill="${a}" opacity="0.28" text-anchor="middle">Aa</text>`;
    case 'frames':
      return `<rect x="770" y="340" width="330" height="220" rx="12" fill="none" stroke="${a}" stroke-width="12" opacity="0.45"/>
              <rect x="810" y="390" width="330" height="220" rx="12" fill="${a}" opacity="0.25"/>`;
    case 'rings':
    default:
      return `<circle cx="950" cy="470" r="150" fill="none" stroke="${a}" stroke-width="26" opacity="0.40"/>
              <circle cx="950" cy="470" r="95" fill="none" stroke="${a}" stroke-width="16" opacity="0.30"/>
              <circle cx="950" cy="470" r="45" fill="${a}" opacity="0.35"/>`;
  }
}

/** Build a 1200x900 (4:3 — matches the ProductCard aspect) SVG cover. */
export function coverSvg(cover) {
  const [c1, c2] = cover.bg;
  const safeTitle = cover.title
    .map((t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;'))
    .join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="900" fill="url(#bg)"/>
  <g transform="translate(0,112)">${motifSvg(cover.motif, cover.accent)}</g>
  <rect x="64" y="96" width="${cover.chip.length * 15 + 44}" height="44" rx="22" fill="${cover.accent}" opacity="0.92"/>
  <text x="86" y="126" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="bold" letter-spacing="3" fill="${c1}">${cover.chip}</text>
  <text x="64" y="430" font-family="Arial, Helvetica, sans-serif" font-size="76" font-weight="bold" fill="#ffffff">${cover.title[0]}</text>
  <text x="64" y="520" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="normal" fill="${cover.accent}">${safeTitle.split(' ').slice(cover.title[0].split(' ').length).join(' ')}</text>
  <rect x="64" y="570" width="140" height="8" rx="4" fill="#ffffff" opacity="0.85"/>
  <text x="64" y="845" font-family="Arial, Helvetica, sans-serif" font-size="26" letter-spacing="6" fill="#ffffff" opacity="0.75">PIXELMART</text>
</svg>`;
}
