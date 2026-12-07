import { existsSync } from 'node:fs';
import { launch } from 'puppeteer-core';
import strings from './report-strings.json' with { type: 'json' };

export interface ReportData {
  lang: 'bn' | 'en';
  organization: string;
  branch: string;
  reportNumber: string;
  version: number;
  amendmentReason: string | null;
  orderNumber: string;
  patient: { name: string; number: string; sex: string; ageYears: number | null };
  referrer: string | null;
  publishedAt: string;
  tests: { name: string; approvedBy: string; values: { name: string; value: string; unit: string | null; range: string | null; flag: string }[] }[];
}

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function reportHtml(d: ReportData): string {
  const t = strings[d.lang] as Record<string, string>;
  const row = (cells: unknown[], tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${escape(c)}</${tag}>`).join('')}</tr>`;
  const age = d.patient.ageYears === null ? '—' : `${d.patient.ageYears} ${t.years}`;
  return `<!doctype html><html lang="${d.lang}"><head><meta charset="utf-8"><style>
    body{font-family:"Noto Sans Bengali","Nirmala UI",Arial,sans-serif;font-size:12px;color:#111}
    h1{font-size:18px;margin:0;text-align:center} h2{font-size:13px;margin:18px 0 4px}
    p{margin:2px 0} .center{text-align:center} .box{border-top:1px solid #333;border-bottom:1px solid #333;padding:6px 0;margin:10px 0}
    table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:3px 6px;border-bottom:1px solid #ddd}
    tr{break-inside:avoid} .note{color:#b83232;font-weight:bold}
  </style></head><body>
  <h1>${escape(d.organization)}</h1><p class="center">${escape(d.branch)}</p>
  <div class="box">
    <p><b>${escape(d.patient.name)}</b> · ${escape(d.patient.number)} · ${escape(t[`sex_${d.patient.sex}`])} · ${escape(age)}</p>
    <p>${escape(t.report)} ${escape(d.reportNumber)} · ${escape(t.version)} ${d.version} · ${escape(t.order)} ${escape(d.orderNumber)} · ${escape(d.publishedAt)}</p>
    ${d.referrer ? `<p>${escape(t.referredBy)}: ${escape(d.referrer)}</p>` : ''}
  </div>
  ${d.amendmentReason ? `<p class="note">${escape(t.amended)}: ${escape(d.amendmentReason)}</p>` : ''}
  ${d.tests
    .map(
      (test) => `<h2>${escape(test.name)}</h2><table>${row([t.parameter, t.value, t.unit, t.range, ''], 'th')}${test.values
        .map((v) => row([v.name, v.value, v.unit, v.range, v.flag === 'none' || v.flag === 'normal' ? '' : t[`flag_${v.flag}`]]))
        .join('')}</table><p>${escape(t.approvedBy)}: ${escape(test.approvedBy)}</p>`,
    )
    .join('')}
  </body></html>`;
}

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

/** Prints our own HTML with the browser installed on the server. It may not run scripts or reach the network. */
export async function renderPdf(html: string): Promise<Buffer> {
  const executablePath = CANDIDATES.find((p) => p && existsSync(p));
  if (!executablePath) throw new Error('No Chrome or Edge found; set CHROME_PATH');
  // ponytail: a browser per report; keep one open (or move to the worker) when publishing becomes frequent.
  const browser = await launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (r) => void (r.url().startsWith('data:') || r.url() === 'about:blank' ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: 'load' });
    return Buffer.from(await page.pdf({ format: 'A4', margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } }));
  } finally {
    await browser.close();
  }
}
