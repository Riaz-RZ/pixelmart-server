// Temp seed: inserts 15 approved products for seller1 with Unsplash covers.
// ImgBB upload step is parked (account blocked uploads, 2026-18) — when it
// recovers, re-add uploadToImgbb() and swap thumbnail/previewImages to the
// rendered covers in .tmp-img/ (see .tmp-covers.mjs).
// Run: node --env-file=.env .tmp-seed-products.mjs
// Deleted after the run (AGENTS §8 test-script convention).
import { MongoClient, ObjectId } from 'mongodb';

const IMG_DIR = '.tmp-img';
const SELLER_ID = new ObjectId('6b24280a16a491db3fa5c9b8');
const STORE_NAME = 'PixelCraft Studio';

// cover key → Unsplash photo id (already verified 200, 4:3 crop params)
const UNSPLASH = {
  'aurora-landing': 'photo-1525547719571-a2d4ac8945e2',
  'nebula-dashboard': 'photo-1551288049-bebda4e38f71',
  'devboard-mern': 'photo-1542831371-29b0f74f9713',
  'gradient-social': 'photo-1724862936518-ae7fcfc052c1',
  'flat-people': 'photo-1552250575-e508473b090f',
  'freelance-ebook': 'photo-1517971071642-34a2d3ecc9cd',
  'pitchflow-deck': 'photo-1542744173-8e7e53415bb0',
  'linearix-icons': 'photo-1626785774573-4b799315345d',
  'groteskly-font': 'photo-1652643105908-d1e6eea8c147',
  'nordic-photos': 'photo-1542435503-956c469947f6',
  'ae-intro-pack': 'photo-1485846234645-a62644f84728',
  'boutique-woo': 'photo-1532453288672-3a27e9be9efd',
  'fintrack-mobile': 'photo-1512428559087-560fa5ceab42',
  'blogpress-next': 'photo-1499750310107-5fef28a66643',
  'retro-badges': 'photo-1590657324600-e473c791b437',
};
const coverUrl = (key) =>
  `https://images.unsplash.com/${UNSPLASH[key]}?auto=format&fit=crop&w=1200&h=900&q=80`;

// cover key → product payload (contract §6 POST /api/seller/products)
const PRODUCTS = [
  {
    cover: 'aurora-landing',
    name: 'Aurora SaaS Landing Page Template',
    category: 'website-templates',
    software: 'HTML',
    shortDescription: 'Responsive 8-section SaaS landing page with pricing table, FAQ and blog layout.',
    fullDescription:
      'A polished, fully responsive landing page template built with semantic HTML and modern CSS. Includes hero, features, testimonials, pricing, FAQ, blog and footer sections, plus a dark mode variant. Mobile-first breakpoints and commented code make it easy to customize for any SaaS launch.',
    regularPrice: 49, discountPrice: 29,
    tags: ['landing page', 'saas', 'responsive', 'html'],
  },
  {
    cover: 'nebula-dashboard',
    name: 'Nebula Dashboard UI Kit',
    category: 'ui-kits',
    software: 'Figma',
    shortDescription: '60+ dark-mode dashboard screens with charts, tables and auth flows.',
    fullDescription:
      'A complete Figma source kit for admin dashboards: 60+ screens covering analytics, orders, users, settings, empty and error states. Auto-layout components, light/dark themes, shared styles and a documented design system included. All charts and tables are editable vector layers.',
    regularPrice: 39, discountPrice: 24,
    tags: ['dashboard', 'figma', 'dark mode', 'admin'],
  },
  {
    cover: 'devboard-mern',
    name: 'DevBoard Task Manager (MERN)',
    category: 'source-code',
    software: 'VS Code',
    shortDescription: 'Full-stack Kanban task manager with JWT auth and drag-and-drop boards.',
    fullDescription:
      'Complete MERN starter: Express REST API with MongoDB, JWT authentication, role-based permissions and a React Kanban client with drag-and-drop, filters and real-time optimistic updates. Includes seed data, ESLint config and a step-by-step setup README.',
    regularPrice: 79, discountPrice: 59,
    tags: ['mern', 'kanban', 'react', 'nodejs'],
  },
  {
    cover: 'gradient-social',
    name: 'Gradient Social Media Pack Vol. 3',
    category: 'graphics',
    software: 'Photoshop',
    shortDescription: '40 editable Instagram post and story templates with bold gradients.',
    fullDescription:
      'Forty print-ready social templates in PSD format with smart objects for one-click image and text replacement. Trendy gradient backgrounds, strong typography presets and matching story sizes included. Organized layers, free font links and a quick-start guide in the download.',
    regularPrice: 25, discountPrice: 15,
    tags: ['social media', 'instagram', 'templates', 'gradient'],
  },
  {
    cover: 'flat-people',
    name: 'Flat People Illustration Set',
    category: 'illustrations',
    software: 'Illustrator',
    shortDescription: '120 vector characters and scenes in a consistent flat design style.',
    fullDescription:
      'A library of 120 flat-style vector illustrations: people, objects, devices and 18 ready-made scenes for landing pages, presentations and app onboarding. Fully editable AI and SVG files, layered and named, with a consistent 24px grid and a curated color palette.',
    regularPrice: 35, discountPrice: 22,
    tags: ['illustration', 'flat design', 'vector', 'people'],
  },
  {
    cover: 'freelance-ebook',
    name: "The Freelance Designer's Playbook",
    category: 'e-books',
    software: 'PDF',
    shortDescription: '120-page guide to pricing, contracts and landing your first clients.',
    fullDescription:
      'A practical e-book for designers going solo: positioning, portfolio building, proposal and contract templates, pricing frameworks, client onboarding checklists and 15 interview questions with successful freelancers. Includes editable Notion and Google Docs templates.',
    regularPrice: 19, discountPrice: 9,
    tags: ['freelance', 'ebook', 'design', 'business'],
  },
  {
    cover: 'pitchflow-deck',
    name: 'PitchFlow Startup Deck Kit',
    category: 'presentations',
    software: 'PowerPoint',
    shortDescription: '90-slide investor deck with charts, timelines and team layouts.',
    fullDescription:
      'A complete 90-slide pitch deck system for startups: problem/solution, market sizing, product, traction charts, business model, roadmap and team slides. Master-slide driven, one-click theme colors, animated transitions and matching keynote-compatible fonts documented.',
    regularPrice: 32, discountPrice: 19,
    tags: ['pitch deck', 'startup', 'presentation', 'investor'],
  },
  {
    cover: 'linearix-icons',
    name: 'Linearix — 500 Line Icons',
    category: 'icons',
    software: 'Figma',
    shortDescription: '500 pixel-perfect 24px line icons in outline and duotone styles.',
    fullDescription:
      'Five hundred consistent 24px icons covering commerce, media, interface, weather and device categories. Delivered as an organized Figma library plus SVG and icon-font formats. Toggle between outline and duotone variants, swap stroke weight globally and export in any size.',
    regularPrice: 18, discountPrice: 11,
    tags: ['icons', 'line icons', 'svg', 'figma'],
  },
  {
    cover: 'groteskly-font',
    name: 'Groteskly Display Font Family',
    category: 'fonts',
    software: 'Illustrator',
    shortDescription: '8-weight grotesk family with alternates, ligatures and multilingual support.',
    fullDescription:
      'A versatile sans-serif display family with eight weights from Thin to Black, matching italics, discretionary ligatures and three stylistic alternates sets. Latin Extended coverage for 60+ languages, Web OTF/WOFF2 files and a specimen PDF included.',
    regularPrice: 45, discountPrice: 28,
    tags: ['font', 'typography', 'sans-serif', 'display'],
  },
  {
    cover: 'nordic-photos',
    name: 'Nordic Workspace Photo Bundle',
    category: 'photos',
    software: 'Lightroom',
    shortDescription: '60 edited workspace photos with matching presets in cool tones.',
    fullDescription:
      'Sixty high-resolution photos (4000px+) of minimal Nordic workspaces, desks and creative tools, all color-graded to a cohesive cool palette. Includes 10 Lightroom presets that match the bundle’s look, plus model and property release notes for commercial use.',
    regularPrice: 29, discountPrice: 18,
    tags: ['photos', 'workspace', 'stock', 'minimal'],
  },
  {
    cover: 'ae-intro-pack',
    name: 'Video Intro Motion Pack (After Effects)',
    category: 'other',
    software: 'After Effects',
    shortDescription: '25 animated logo intros and lower thirds with one-click color control.',
    fullDescription:
      'Twenty-five dynamic logo reveals and lower-third animations for AE CC 2020+. Each comp uses a single color-control layer, includes sound effects and renders in 4K. No plugins required, with a video walkthrough covering text, logo and timing adjustments.',
    regularPrice: 55, discountPrice: 34,
    tags: ['motion graphics', 'intro', 'after effects', 'logo'],
  },
  {
    cover: 'boutique-woo',
    name: 'Boutique Store WooCommerce Theme',
    category: 'website-templates',
    software: 'WordPress',
    shortDescription: 'Elegant WooCommerce theme with 6 home layouts and quick-view cart.',
    fullDescription:
      'A conversion-focused WooCommerce theme for fashion and lifestyle shops: six homepage layouts, AJAX filtering, quick view, wishlist and a distraction-free checkout. RTL-ready, WPBakery and block editor compatible, with one-click demo import and child theme included.',
    regularPrice: 65, discountPrice: 45,
    tags: ['wordpress', 'woocommerce', 'ecommerce', 'theme'],
  },
  {
    cover: 'fintrack-mobile',
    name: 'FinTrack Mobile Banking Kit',
    category: 'ui-kits',
    software: 'Figma',
    shortDescription: '45 banking app screens: cards, transfers, budgets and analytics.',
    fullDescription:
      'Forty-five production-ready mobile screens for fintech apps covering onboarding, KYC, card management, peer transfers, budgeting and spending analytics. Variants for light and dark mode, auto-layout components, accessible contrast and a documented type scale.',
    regularPrice: 34, discountPrice: 21,
    tags: ['mobile', 'fintech', 'ui kit', 'banking'],
  },
  {
    cover: 'blogpress-next',
    name: 'BlogPress Headless Blog Starter',
    category: 'source-code',
    software: 'VS Code',
    shortDescription: 'Next.js + MDX blog with syntax highlighting, RSS and SEO baked in.',
    fullDescription:
      'A clean headless blog starter using Next.js App Router and MDX. Ships with syntax highlighting, reading-time estimates, tag and category pages, RSS/sitemap generation, OpenGraph images and a commented content folder. Deploy to Vercel in under five minutes.',
    regularPrice: 42, discountPrice: 30,
    tags: ['nextjs', 'blog', 'mdx', 'seo'],
  },
  {
    cover: 'retro-badges',
    name: 'Retro Badge & Emblem Creator',
    category: 'graphics',
    software: 'Photoshop',
    shortDescription: '30 editable badge emblems with retro textures and smart objects.',
    fullDescription:
      'A badge-making kit with 30 fully layered retro emblems: shields, crests, banners and circular stamps. Smart objects let you swap text and icons instantly, while six texture overlays add authentic wear. Great for brands, merchandise and packaging mockups.',
    regularPrice: 27, discountPrice: 16,
    tags: ['badges', 'emblem', 'retro', 'branding'],
  },
];

const client = new MongoClient(process.env.DB_URI);
await client.connect();
const db = client.db(process.env.DB_NAME ?? 'pixelmart');

try {
  // 1. Give the seller a real store name (denormalized into sellerName)
  const seller = await db.collection('user').findOne({ _id: SELLER_ID });
  if (!seller) throw new Error('seller user not found');
  if (!seller.storeName) {
    await db.collection('user').updateOne(
      { _id: SELLER_ID },
      { $set: { storeName: STORE_NAME, storeDescription: 'Premium templates, UI kits and dev starters.', updatedAt: new Date() } }
    );
    console.log('seller storeName set:', STORE_NAME);
  }
  const sellerName = seller.storeName || seller.name || STORE_NAME;

  // 2. Cover URLs (Unsplash, verified 200; swap to .tmp-img/ + ImgBB later)
  const urls = {};
  for (const p of PRODUCTS) {
    if (!UNSPLASH[p.cover]) throw new Error(`no Unsplash id for cover: ${p.cover}`);
    urls[p.cover] = coverUrl(p.cover);
    console.log('cover', p.cover, '->', urls[p.cover]);
  }

  // 3. Insert approved products (skip names that already exist)
  const now = Date.now();
  let inserted = 0;
  for (let i = 0; i < PRODUCTS.length; i++) {
    const p = PRODUCTS[i];
    const exists = await db.collection('products').findOne({ name: p.name });
    if (exists) {
      console.log('skip (exists):', p.name);
      continue;
    }
    const createdAt = new Date(now - (15 - i) * 24 * 60 * 60 * 1000); // staggered over the last 15 days
    await db.collection('products').insertOne({
      sellerId: SELLER_ID,
      sellerName,
      name: p.name,
      category: p.category,
      software: p.software,
      shortDescription: p.shortDescription,
      fullDescription: p.fullDescription,
      thumbnail: urls[p.cover],
      previewImages: [urls[p.cover]],
      regularPrice: p.regularPrice,
      discountPrice: p.discountPrice,
      effectivePrice: p.discountPrice ?? p.regularPrice,
      tags: p.tags,
      status: 'approved',
      totalSales: 0,
      rating: { avg: 0, count: 0 },
      createdAt,
      updatedAt: createdAt,
    });
    inserted++;
    console.log('inserted:', p.name, `(${p.category}, $${p.discountPrice ?? p.regularPrice})`);
  }

  const total = await db.collection('products').countDocuments();
  console.log(`\nDONE — inserted ${inserted}, products collection now has ${total} docs`);
} finally {
  await client.close();
}
