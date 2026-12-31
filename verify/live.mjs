import { chromium } from 'playwright';
import { randomBytes } from 'crypto';
import fs from 'fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const API = 'https://localhost:8443/fineract-provider/api/v1';
const call = async (auth, method, path, body) => {
  const r = await fetch(API + path, { method, headers: { 'Fineract-Platform-TenantId': 'default', 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(auth).toString('base64') }, body: body && JSON.stringify(body) });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const admin = 'mifos:password';
const ok = async (...a) => { const r = await call(admin, ...a); if (r.status >= 300) throw new Error(`${a[0]} ${a[1]} ${r.status} ${JSON.stringify(r.data).slice(0, 900)}`); return r.data; };
const day = '2026-12-01', D = { locale: 'en', dateFormat: 'yyyy-MM-dd' };
const client = (await ok('POST', '/clients', { officeId: 1, legalFormId: 1, firstname: 'Asha', lastname: 'Trader', active: true, activationDate: '2026-01-05', submittedOnDate: '2026-01-05', ...D })).clientId;
const product = async (name, shortName, currencyCode, digitsAfterDecimal) => (await ok('POST', '/savingsproducts', { name, shortName, currencyCode, digitsAfterDecimal, inMultiplesOf: 0, nominalAnnualInterestRate: 0, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4, interestCalculationType: 1, interestCalculationDaysInYearType: 365, accountingRule: 1, locale: 'en' })).resourceId;
const products = { USD: await product('Everyday savings', 'EVRY', 'USD', 2), JPY: await product('Yen savings', 'YENS', 'JPY', 0) };
async function deposit(cur) {
  const id = (await ok('POST', '/savingsaccounts', { clientId: client, productId: products[cur], submittedOnDate: day, ...D })).savingsId;
  await ok('POST', `/savingsaccounts/${id}?command=approve`, { approvedOnDate: day, ...D });
  await ok('POST', `/savingsaccounts/${id}?command=activate`, { activatedOnDate: day, ...D });
  const tx = (await ok('POST', `/savingsaccounts/${id}/transactions?command=deposit`, { transactionDate: day, transactionAmount: 500, paymentTypeId: 1, ...D })).resourceId;
  return { id, tx };
}
const balance = async (id) => { const a = await ok('GET', `/savingsaccounts/${id}?associations=transactions`); return `balance ${a.summary.accountBalance}, transactions ` + a.transactions.map((t) => `${t.amount}${t.reversed ? ' reversed' : ''}`).join(', '); };
fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
for (const [app, base] of Object.entries({ before: 'http://localhost:4200', after: 'http://localhost:4201' })) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('response', (r) => { if (r.request().method() === 'POST' && r.url().includes('modify')) console.log('  modify', r.status(), r.url().split('/v1')[1], r.request().postData()); });
  await page.goto(base + '/#/login');
  await page.locator('input[formcontrolname="username"]').fill('mifos');
  await page.locator('input[formcontrolname="password"]').fill('password');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL((x) => !x.href.includes('login'), { timeout: 45000 });
  await page.waitForTimeout(1500);
  for (const [cur, small, least] of [['USD', '0.001', '0.01'], ['JPY', '0.4', '1']]) for (const value of [small, least]) {
    const { id, tx } = await deposit(cur);
    // Leave the previous edit page first, as a user does.
    await page.goto(`${base}/#/clients/${client}/savings-accounts/${id}/transactions`); await page.waitForTimeout(1500);
    await page.goto(`${base}/#/clients/${client}/savings-accounts/${id}/transactions/${tx}/edit`);
    const input = page.locator('mifosx-input-amount input'); await input.waitFor({ timeout: 30000 }); await page.waitForTimeout(800);
    await input.click(); await input.fill(value); await input.blur(); await page.waitForTimeout(500);
    const submit = page.getByRole('button', { name: 'Submit' }); const enabled = await submit.isEnabled();
    const errors = (await page.locator('mat-error').allInnerTexts()).join(' | ');
    await page.screenshot({ path: `shots/${app}-${cur}-${value}.png` });
    if (enabled) { await submit.click(); await page.waitForTimeout(3000); await page.goto(`${base}/#/clients/${client}/savings-accounts/${id}/transactions`); await page.waitForTimeout(2500); await page.screenshot({ path: `shots/${app}-${cur}-${value}-saved.png` }); }
    console.log(app, 'account', id, cur, value, '| Submit', enabled ? 'enabled' : 'disabled', '| error:', errors, '|', await balance(id));
  }
  await page.context().close();
}
await browser.close();
