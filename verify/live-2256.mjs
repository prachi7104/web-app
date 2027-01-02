// WEB-2256 in the browser, against a real Fineract.
import { chromium } from 'playwright';
import fs from 'fs';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const API = 'https://localhost:8443/fineract-provider/api/v1', base = 'http://localhost:4200';
const call = async (method, path, body) => {
  const r = await fetch(API + path, { method, headers: { 'Fineract-Platform-TenantId': 'default', 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('mifos:password').toString('base64') }, body: body && JSON.stringify(body) });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const ok = async (...a) => { const r = await call(...a); if (r.status >= 300) throw new Error(`${a[0]} ${a[1]} ${r.status} ${JSON.stringify(r.data).slice(0, 900)}`); return r.data; };
const why = (d) => (d?.errors?.length ? d.errors.map((e) => e.defaultUserMessage) : [d?.defaultUserMessage ?? d]).join(' | ');
const D = { locale: 'en', dateFormat: 'yyyy-MM-dd' }, start = '2026-01-05';
const iso = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10), today = iso(0);
const client = async (firstname, lastname) => (await ok('POST', '/clients', { officeId: 1, legalFormId: 1, firstname, lastname, active: true, activationDate: start, submittedOnDate: start, ...D })).clientId;
const ids = { asha: await client('Asha', 'Rao'), bela: await client('Bela', 'Nair') };
const group = (await ok('POST', '/groups', { name: 'Lotus farmers', officeId: 1, active: true, activationDate: start, submittedOnDate: start, clientMembers: Object.values(ids), ...D })).groupId;
const fee = async (name, amount) => (await ok('POST', '/charges', { name, chargeAppliesTo: 1, currencyCode: 'USD', amount, chargeTimeType: 1, chargeCalculationType: 1, chargePaymentMode: 0, active: true, penalty: false, locale: 'en' })).resourceId;
const fees = [await fee('Seed loan fee', 50), await fee('Tool loan fee', 5)];
const product = async (name, shortName, extra = {}) => (await ok('POST', '/loanproducts', { name, shortName, currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, principal: 1000, minPrincipal: 100, maxPrincipal: 5000, numberOfRepayments: 12, repaymentEvery: 1, repaymentFrequencyType: 2, interestRatePerPeriod: 2, interestRateFrequencyType: 2, amortizationType: 1, interestType: 0, interestCalculationPeriodType: 1, transactionProcessingStrategyCode: 'mifos-standard-strategy', loanScheduleType: 'CUMULATIVE', accountingRule: 1, daysInYearType: 1, daysInMonthType: 1, isInterestRecalculationEnabled: false, locale: 'en', ...extra })).resourceId;
const seed = await product('Seed loan', 'SEED', { charges: [{ id: fees[0] }] }), tool = await product('Tool loan', 'TOOL', { charges: [{ id: fees[1] }] });
const tranche = await product('House loan in tranches', 'TRCH', { allowPartialPeriodInterestCalculation: true, multiDisburseLoan: true, maxTrancheCount: 3, outstandingLoanBalance: 5000 });
const surveyed = await product('Surveyed loan', 'SRVY');
const memberLoans = async () => (await ok('GET', `/groups/${group}/accounts`)).memberLoanAccounts ?? [];

async function scenario(name, run) {
  console.log(`\n##### ${name}`);
  try { await run(); } catch (e) { failed++; console.log('ERROR', e.message.slice(0, 900)); if (page) await full(`error-${name.slice(0, 2).trim()}`).catch(() => {}); }
}
let page, failed = 0;
const full = (name) => page.screenshot({ path: `shots/${name}.png`, fullPage: true });

fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', (e) => console.log('  pageerror', e.message.slice(0, 300)));
page.on('response', async (r) => {
  if (r.request().method() !== 'POST' || !/batches|\/loans(\?|$)/.test(r.url())) return;
  const sent = r.request().postData(), answer = await r.text().catch(() => '');
  const bodies = /batches/.test(r.url()) ? JSON.parse(sent).map((x) => JSON.parse(x.body)) : [JSON.parse(sent)];
  for (const b of bodies) console.log('  sent', /calculate/.test(r.url()) ? 'schedule' : 'loan', JSON.stringify({ productId: b.productId, clientId: b.clientId, principal: b.principal, charges: b.charges, disbursementData: b.disbursementData, datatables: b.datatables }));
  if (!/calculate/.test(r.url())) console.log('  answer', r.status(), answer.slice(0, 900));
});
await page.goto(base + '/#/login');
await page.locator('input[formcontrolname="username"]').fill('mifos');
await page.locator('input[formcontrolname="password"]').fill('password');
await page.getByRole('button', { name: 'Login' }).click();
await page.waitForURL((x) => !x.href.includes('login'), { timeout: 45000 });
await page.waitForTimeout(1500);
const step = async (name) => { await page.locator('mat-step-header', { hasText: name }).first().click(); await page.waitForTimeout(700); };
const product2 = async (name) => { await step('DETAILS'); await page.locator('mat-select[formcontrolname="productId"]').click(); await page.locator('mat-option', { hasText: name }).first().click(); await page.waitForTimeout(1800); };
async function open(path, name) {
  await page.goto(base + '/#/login'); await page.goto(`${base}/#/${path}`); await page.waitForTimeout(1500); const leave = page.getByRole('button', { name: 'Leave and discard changes' }); if (await leave.isVisible()) { await leave.click(); await page.waitForTimeout(1000); await page.goto(`${base}/#/${path}`); } await page.waitForTimeout(2000); await product2(name);
  for (const control of ['submittedOnDate', 'expectedDisbursementDate']) {
    await page.locator(`mat-form-field:has(input[formcontrolname="${control}"]) mat-datepicker-toggle button`).click();
    await page.locator('.mat-calendar-body-today').click(); await page.waitForTimeout(400);
  }
}
const glim = `groups/${group}/loans-accounts/glim-account/create`, single = `clients/${ids.asha}/loans-accounts/create`;
async function members(amounts) {
  await step('Active Client Members');
  for (const [id, amount] of amounts) { const row = page.locator('mifosx-loans-active-client-members tr.mat-mdc-row', { has: page.locator(`td:text-is("${id}")`) }); await row.locator('mat-checkbox input').check(); await row.locator('input[type="number"]').fill(String(amount)); }
  await page.waitForTimeout(400);
}
async function addTranche(amount) {
  await page.locator('mifosx-loans-account-terms-step button:has(fa-icon[icon="plus-circle"])').filter({ visible: true }).first().click();
  const dialog = page.locator('mat-dialog-container'); await dialog.locator('input[type="number"]').fill(String(amount));
  await dialog.getByRole('button', { name: 'Add' }).click(); await page.waitForTimeout(500);
}
async function submit() {
  await step('PREVIEW'); await page.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' }).click(); await page.waitForTimeout(3000);
  console.log('  page', page.url().split('#')[1], '| message:', (await page.locator('mat-snack-bar-container').allInnerTexts()).join(' ').replace(/\s+/g, ' '));
}
const principal = async (value) => { await step('TERMS'); const x = page.locator('mifosx-loans-account-terms-step mifosx-input-amount input').first(); await x.click(); await page.keyboard.press('Control+A'); await page.keyboard.type(String(value)); await x.blur(); await page.waitForTimeout(400); };
const schedule = async () => { const t = (await page.locator('mifosx-loans-account-schedule-step').innerText()).replace(/\s+/g, ' '); return t.slice(0, 700); };


const loan = (id) => ok('GET', `/loans/${id}?associations=all`);
const same = (label, got, want) => { const fine = JSON.stringify(got) === JSON.stringify(want); if (!fine) failed++; console.log(fine ? '  PASS' : '  FAIL', label, JSON.stringify(got), fine ? '' : 'expected ' + JSON.stringify(want)); };
const fresh = async (run) => { const had = new Set((await memberLoans()).map((l) => l.id)); await run(); const ids = (await memberLoans()).map((l) => l.id).filter((id) => !had.has(id)).sort((a, b) => a - b); return Promise.all(ids.map(loan)); };
const tranches = (l) => [...(l.disbursementDetails ?? [])].sort((a, b) => a.id - b.id).map((d) => d.principal);
const tranchePage = async (second, rows) => { await step('TERMS'); for (const x of rows) await addTranche(x); await members([[ids.asha, 1000], [ids.bela, second]]); };

await scenario('1 tranches split for each member, approved and paid out from the group page API', async () => {
  await open(glim, 'House loan');
  const made = await fresh(async () => { await tranchePage(500, [600, 400]); await full('1-members'); await submit(); });
  same('tranches', made.map(tranches), [[600, 400], [300, 200]]);
  const g = Number(page.url().match(/glim-account\/(\d+)/)?.[1]);
  same('approve', (await call('POST', `/loans/glimAccount/${g}?command=approve`, { approvalFormData: made.map((l) => ({ loanId: l.id, approvedLoanAmount: l.principal, approvedOnDate: today, expectedDisbursementDate: today, ...D })), glimPrincipal: 1500, locale: 'en' })).status, 200);
  same('disburse', (await call('POST', `/loans/glimAccount/${g}?command=disburse`, { actualDisbursementDate: today, ...D })).status, 200);
  // Both tranches are due today here, so both are paid.
  same('paid out', (await Promise.all(made.map((l) => loan(l.id)))).map((l) => l.transactions.filter((x) => x.type.disbursement).reduce((s, x) => s + x.amount, 0)), [1000, 500]);
});
await scenario('2 amounts that do not divide evenly', async () => {
  await open(glim, 'House loan');
  const made = await fresh(async () => { await tranchePage(500.05, [333.33, 333.33, 333.34]); await submit(); });
  same('tranches', made.map(tranches), [[333.33, 333.33, 333.34], [166.68, 166.68, 166.69]]);
  same('sum', made.map((l) => Number(tranches(l).reduce((s, x) => s + x, 0).toFixed(2))), [1000, 500.05]);
});
await scenario('3 tranches entered, then another product', async () => {
  await open(glim, 'House loan'); await step('TERMS'); await addTranche(600); await product2('Tool loan');
  const made = await fresh(async () => { await members([[ids.asha, 1000]]); await submit(); });
  same('product, charges, tranches', made.map((l) => [l.loanProductName, l.charges.map((c) => c.amount), tranches(l)]), [['Tool loan', [5], []]]);
});
await scenario('4 charge of the first product, then another product', async () => {
  await open(glim, 'Seed loan'); await product2('Tool loan'); await step('CHARGES'); await full('4-charges');
  const made = await fresh(async () => { await members([[ids.asha, 1000], [ids.bela, 500]]); await submit(); });
  same('charges', made.map((l) => l.charges.map((c) => [c.name, c.amount])), [[['Tool loan fee', 5]], [['Tool loan fee', 5]]]);
});
await scenario('5 tranches again after coming back to the product', async () => {
  await open(glim, 'House loan'); await step('TERMS'); await addTranche(1000); await product2('Seed loan'); await product2('House loan');
  const made = await fresh(async () => { await tranchePage(500, [700, 300]); await submit(); });
  same('tranches', made.map(tranches), [[700, 300], [350, 150]]); same('charges', made.map((l) => (l.charges ?? []).length), [0, 0]);
});
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
