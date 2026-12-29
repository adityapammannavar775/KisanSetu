import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Collections, PluginConfigDoc, PluginLinkDoc, SchemeDoc, SchemeLinkDoc } from './db.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCHEMES_MD_NAME = 'karnataka-farmer-schemes_34cb2f66.md';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https:\/\/[^\s),;]+/g) || [];
  return [...new Set(matches.map((u) => u.replace(/\.$/, '')))];
}

function labelForUrl(url: string, fallback = 'Official portal'): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host.includes('raitamitra')) return 'Raita Mitra';
    if (host.includes('sevasindhuservices')) return 'Seva Sindhu';
    if (host.includes('samrakshane')) return 'Samrakshane';
    if (host.includes('krishimaratavahini')) return 'Krishi Marata Vahini';
    if (host.includes('souramitra')) return 'Karnataka PM-KUSUM';
    if (host.includes('pmkusum')) return 'PM-KUSUM';
    if (host.includes('pmfby')) return 'PMFBY';
    if (host.includes('enam')) return 'e-NAM';
    if (host.includes('midh')) return 'MIDH';
    if (host.includes('nhb')) return 'NHB';
    if (host.includes('horticulture.karnataka')) return 'KA Horticulture';
    if (host.includes('kmdc')) return 'KMDC';
    if (host.includes('jansamarth')) return 'JanSamarth';
    if (host.includes('sbi.bank.in')) return 'SBI';
    if (host.includes('canarabank')) return 'Canara Bank';
    if (host.includes('bankofbaroda')) return 'Bank of Baroda';
    if (host.includes('pnb.bank.in')) return 'PNB';
    if (host.includes('hdfc.bank.in')) return 'HDFC Bank';
    if (host.includes('icici.bank.in')) return 'ICICI Bank';
    if (host.includes('axis.bank.in')) return 'Axis Bank';
    return fallback;
  } catch {
    return fallback;
  }
}

function parseMarkdownTableRows(sectionText: string): string[][] {
  const lines = sectionText.split(/\r?\n/);
  const rows: string[][] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim());
    // Skip separator rows like |---|---|
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
    rows.push(cells);
  }
  // Drop header row if present
  return rows.length > 1 ? rows.slice(1) : [];
}

function splitSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string>();
  const parts = markdown.split(/^##\s+/m);
  for (const part of parts.slice(1)) {
    const newlineIdx = part.indexOf('\n');
    const heading = (newlineIdx === -1 ? part : part.slice(0, newlineIdx)).trim();
    const body = newlineIdx === -1 ? '' : part.slice(newlineIdx + 1);
    sections.set(heading, body);
  }
  return sections;
}

function loadSchemesFromMarkdown(): Omit<SchemeDoc, 'updatedAt'>[] {
  const candidatePaths = [
    path.resolve(__dirname, '../private-guides', SCHEMES_MD_NAME),
  ];
  const filePath = candidatePaths.find((p) => fs.existsSync(p));
  if (!filePath) {
    throw new Error(`Could not find ${SCHEMES_MD_NAME} to seed schemes collection.`);
  }

  const raw = fs.readFileSync(filePath, 'utf8');
  const compiledMatch = raw.match(/Compiled:\s*(.+)/i);
  const compiledDate = compiledMatch ? compiledMatch[1].trim() : '28 December 2026';
  const checkedDate = `checked ${compiledDate}`;
  const sections = splitSections(raw);

  const schemes: Omit<SchemeDoc, 'updatedAt'>[] = [];
  let sortOrder = 1;

  const pushTableSchemes = (headingPrefix: string, cat: string) => {
    for (const [heading, body] of sections.entries()) {
      if (!heading.startsWith(headingPrefix)) continue;
      const rows = parseMarkdownTableRows(body);
      for (const cells of rows) {
        if (cells.length < 4) continue;
        const [level, rawName, rawBenefit, rawLink] = cells;
        const urls = extractUrls(rawLink);
        const links: SchemeLinkDoc[] = urls.map((url) => ({
          label: urls.length === 1 ? labelForUrl(url, 'Official portal') : labelForUrl(url),
          url,
        }));
        const desc = `${rawBenefit.replace(/\.$/, '')}. You may be eligible.`;
        schemes.push({
          schemeKey: slugify(`${cat}-${level}-${rawName}`),
          cat,
          level,
          name: rawName,
          desc,
          links,
          checkedDate,
          sourceFile: SCHEMES_MD_NAME,
          sortOrder: sortOrder++,
        });
      }
    }
  };

  pushTableSchemes('2.', 'Equipment');
  pushTableSchemes('3.', 'Water & Solar');
  pushTableSchemes('5.', 'Income & Insurance');

  // Section 4: Schemes by category
  for (const [heading, body] of sections.entries()) {
    if (!heading.startsWith('4.')) continue;
    const sevaUrl = extractUrls(body).find((u) => u.includes('sevasindhuservices')) || 'https://sevasindhuservices.karnataka.gov.in';
    const kmdcUrl = extractUrls(body).find((u) => u.includes('kmdc.karnataka')) || 'https://kmdc.karnataka.gov.in';
    schemes.push({
      schemeKey: 'category-sc-st-bc-corporations',
      cat: 'Category & Loans',
      level: 'Karnataka',
      name: 'SC / ST / BC Corporations',
      desc: 'Dr. B.R. Ambedkar (SC), Maharshi Valmiki (ST), and D. Devaraj Urs / community BC development schemes via Seva Sindhu. You may be eligible.',
      links: [{ label: 'Seva Sindhu', url: sevaUrl }],
      checkedDate,
      sourceFile: SCHEMES_MD_NAME,
      sortOrder: sortOrder++,
    });
    schemes.push({
      schemeKey: 'category-minorities-kmdc',
      cat: 'Category & Loans',
      level: 'Karnataka',
      name: 'Minorities (KMDC)',
      desc: 'Karnataka Minorities Development Corporation schemes. You may be eligible.',
      links: [{ label: 'KMDC', url: kmdcUrl }],
      checkedDate,
      sourceFile: SCHEMES_MD_NAME,
      sortOrder: sortOrder++,
    });
  }

  // Section 6: Loans and Kisan Credit Card
  for (const [heading, body] of sections.entries()) {
    if (!heading.startsWith('6.')) continue;
    const portalMatch = body.match(/Government portal:\*\*\s*(https:\/\/[^\s]+)/i);
    const links: SchemeLinkDoc[] = [];
    if (portalMatch) {
      links.push({ label: 'JanSamarth', url: portalMatch[1].trim() });
    }
    const bankRows = parseMarkdownTableRows(body);
    const offlineBanks: string[] = [];
    for (const cells of bankRows) {
      if (cells.length < 3) continue;
      const bankName = cells[1];
      const urls = extractUrls(cells[2]);
      if (urls.length > 0) {
        links.push({ label: labelForUrl(urls[0], bankName), url: urls[0] });
      } else {
        offlineBanks.push(bankName);
      }
    }
    const offlineNote = offlineBanks.length
      ? ` Branch-only options: ${offlineBanks.join(', ')}.`
      : '';
    schemes.push({
      schemeKey: 'loans-kisan-credit-card',
      cat: 'Category & Loans',
      level: 'India',
      name: 'Kisan Credit Card (KCC) & Loans',
      desc: `Reported 7% interest up to ₹3 lakh, about 4% with timely repayment, and no collateral up to ₹2 lakh. Banks decide approval and limits.${offlineNote} Look for Agriculture loans → Kisan Credit Card. You may be eligible. Never share an OTP or PIN.`,
      links,
      checkedDate,
      sourceFile: SCHEMES_MD_NAME,
      sortOrder: sortOrder++,
    });
  }

  // Section 1 note: FRUITS ID prerequisite card
  for (const [heading, body] of sections.entries()) {
    if (!heading.startsWith('1.')) continue;
    const fruitsUrl = extractUrls(body).find((u) => u.includes('fruits.karnataka')) || 'https://fruits.karnataka.gov.in';
    schemes.unshift({
      schemeKey: 'before-applying-fruits-id',
      cat: 'Equipment',
      level: 'Karnataka',
      name: 'FRUITS ID (Before Applying)',
      desc: 'Register first for Karnataka schemes. Usual documents: Aadhaar, land record (RTC), bank passbook, photo, and caste certificate if applicable. Help: Raitha Samparka Kendra or Kisan Call Centre 1800-180-1551.',
      links: [{ label: 'Register FRUITS ID', url: fruitsUrl }],
      checkedDate,
      sourceFile: SCHEMES_MD_NAME,
      sortOrder: 0,
    });
  }

  return schemes;
}

const DEFAULT_PLUGIN_LINKS: Omit<PluginLinkDoc, 'updatedAt'>[] = [
  {
    key: 'imd-weather',
    group: 'weather',
    label: 'IMD Weather',
    url: 'https://mausam.imd.gov.in',
    description: 'Official India Meteorological Department weather forecasts.',
    sortOrder: 1,
  },
  {
    key: 'ksndmc-weather',
    group: 'weather',
    label: 'KSNDMC Weather',
    url: 'https://ksndmc.org',
    description: 'Official Karnataka State Natural Disaster Monitoring Centre weather updates.',
    sortOrder: 2,
  },
  {
    key: 'tractor-rental',
    group: 'rental',
    label: 'Open tractor and equipment rental',
    url: 'https://ai.studio/apps/80002d58-7d1c-488a-8708-609197601384',
    description: 'Tractor and farm equipment rental app. Prices and availability are not invented here.',
    sortOrder: 3,
  },
  {
    key: 'krishi-marata-vahini',
    group: 'mandi',
    label: 'Krishi Marata Vahini',
    url: 'https://krishimaratavahini.karnataka.gov.in',
    description: 'Official Karnataka APMC mandi price portal.',
    sortOrder: 4,
  },
  {
    key: 'fruits-id',
    group: 'schemes',
    label: 'Register FRUITS ID',
    url: 'https://fruits.karnataka.gov.in',
    description: 'Required farmer registration ID before applying for Karnataka schemes.',
    sortOrder: 5,
  },
  {
    key: 'bhuvan-groundwater',
    group: 'groundwater',
    label: 'Open Bhuvan map',
    url: 'https://bhuvan-app1.nrsc.gov.in/gwis/gwis.php',
    description: 'ISRO Bhuvan Ground Water Prospects map for Karnataka.',
    sortOrder: 6,
  },
];

const DEFAULT_PLUGIN_CONFIGS: Omit<PluginConfigDoc, 'updatedAt'>[] = [
  {
    key: 'nearby_categories',
    title: 'Nearby Search Categories',
    data: {
      disclaimer: 'Map results are not verified or endorsed. Call before travelling.',
      gpsStored: false,
      items: [
        {
          label: 'Storage',
          keywords: 'cold storage, warehouse',
          hint: 'Find cold storages and warehouses nearby',
        },
        {
          label: 'Machines',
          keywords: 'Krishi Yantra Dhare, tractor rental',
          hint: 'Custom hiring centres and tractor rentals',
        },
        {
          label: 'Seeds',
          keywords: 'licensed seed dealer, Karnataka State Seeds Corporation',
          hint: 'Always ask for a bill and keep the packet tag',
        },
        {
          label: 'Help',
          keywords: 'Raitha Samparka Kendra, Krishi Vigyan Kendra',
          hint: 'Local agriculture office and KVK experts',
        },
      ],
    },
  },
  {
    key: 'groundwater_guide',
    title: 'Groundwater / Borewell (Bhuvan)',
    data: {
      url: 'https://bhuvan-app1.nrsc.gov.in/gwis/gwis.php',
      howToUse: [
        'In Google Maps, press and hold on your field and copy the two numbers (location).',
        'Open the Bhuvan link. A computer or large screen is easier.',
        'Select State: Karnataka, then your District and Taluk.',
        'Tick "Ground Water Prospects".',
        'Paste your location in the search box and search.',
        'Open "Legend". Match the colour and lines at your field. Click the spot for rock type and landform.',
      ],
      howToRead: [
        'Colour = expected water yield (LPM = litres per minute): violet above 800, blue 400-800, light blue 200-400, green 100-200, yellow 50-100, orange 30-50, brown 20-30, pink 10-20.',
        'Lines = suggested well depth: horizontal below 30 m, slanting 30-80 m, vertical above 80 m.',
        'Solid red = water runs off; not suitable for groundwater.',
        'Red lines pattern over hills = water mainly in valley portions.',
      ],
      alwaysSay: [
        'The map shows chances of water. It does not prove water is present.',
        'Before drilling, get a site survey by a hydrogeologist (resistivity survey).',
        'Ask the local groundwater office about permission and registration.',
        'Close or cap a failed borewell at once, so no child can fall in.',
      ],
      neverSay: 'Never promise water, depth or yield. Never decide from a photo or place name alone.',
    },
  },
];

export interface SeedSummary {
  schemes: { total: number; inserted: number; updated: number };
  pluginLinks: { total: number; inserted: number; updated: number };
  pluginConfigs: { total: number; inserted: number; updated: number };
}

export async function seedPluginsData(cols: Collections): Promise<SeedSummary> {
  const now = new Date();
  const schemes = loadSchemesFromMarkdown();

  const schemeOps = schemes.map((s) => ({
    updateOne: {
      filter: { schemeKey: s.schemeKey },
      update: {
        $set: { ...s, updatedAt: now },
      },
      upsert: true,
    },
  }));

  const linkOps = DEFAULT_PLUGIN_LINKS.map((l) => ({
    updateOne: {
      filter: { key: l.key },
      update: {
        $set: { ...l, updatedAt: now },
      },
      upsert: true,
    },
  }));

  const configOps = DEFAULT_PLUGIN_CONFIGS.map((c) => ({
    updateOne: {
      filter: { key: c.key },
      update: {
        $set: { ...c, updatedAt: now },
      },
      upsert: true,
    },
  }));

  const [schemeResult, linkResult, configResult] = await Promise.all([
    schemeOps.length ? cols.schemes.bulkWrite(schemeOps, { ordered: false }) : null,
    linkOps.length ? cols.plugin_links.bulkWrite(linkOps, { ordered: false }) : null,
    configOps.length ? cols.plugins.bulkWrite(configOps, { ordered: false }) : null,
  ]);

  const summary: SeedSummary = {
    schemes: {
      total: schemes.length,
      inserted: schemeResult?.upsertedCount || 0,
      updated: schemeResult?.modifiedCount || 0,
    },
    pluginLinks: {
      total: DEFAULT_PLUGIN_LINKS.length,
      inserted: linkResult?.upsertedCount || 0,
      updated: linkResult?.modifiedCount || 0,
    },
    pluginConfigs: {
      total: DEFAULT_PLUGIN_CONFIGS.length,
      inserted: configResult?.upsertedCount || 0,
      updated: configResult?.modifiedCount || 0,
    },
  };

  console.log(
    `[KisanSetu Seed] schemes: ${summary.schemes.total} (${summary.schemes.inserted} new), plugin_links: ${summary.pluginLinks.total} (${summary.pluginLinks.inserted} new), plugins: ${summary.pluginConfigs.total} (${summary.pluginConfigs.inserted} new).`
  );
  return summary;
}
