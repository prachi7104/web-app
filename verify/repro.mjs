// Reproduces the open leads on a real Fineract. It reports what happens and does not pass or fail.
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
  try { await run(); } catch (e) { console.log('ERROR', e.message.slice(0, 1500)); if (page) await full(`error-${name.slice(0, 2).trim()}`).catch(() => {}); }
}
let page;
const full = (name) => page.screenshot({ path: `shots/${name}.png`, fullPage: true });

await scenario('1 API: what Fineract accepts for a GLIM loan with tranches', async () => {
  const appId = () => 1000 + Math.floor(Math.random() * 1e8);
  const loan = (clientId, principal, tranches, link) => ({ clientId, groupId: group, productId: tranche, loanType: 'glim', principal, totalLoan: 1500, loanTermFrequency: 12, loanTermFrequencyType: 2, numberOfRepayments: 12, repaymentEvery: 1, repaymentFrequencyType: 2, interestRatePerPeriod: 2, amortizationType: 1, interestType: 0, interestCalculationPeriodType: 1, transactionProcessingStrategyCode: 'mifos-standard-strategy', submittedOnDate: today, expectedDisbursementDate: today, maxOutstandingLoanBalance: 5000, charges: [], ...(tranches ? { disbursementData: tranches.map(([principal, expectedDisbursementDate]) => ({ principal, expectedDisbursementDate })) } : {}), ...link, ...D });
  const send = async (label, a, b) => {
    const applicationId = appId();
    const body = [loan(ids.asha, 1000, a, { applicationId, isParentAccount: true }), loan(ids.bela, 500, b, { applicationId, lastApplication: true })].map((x, i) => ({ requestId: i, method: 'POST', relativeUrl: 'loans', body: JSON.stringify(x) }));
    const r = await call('POST', '/batches?enclosingTransaction=true', body);
    console.log(label, '->', r.data.map?.((x) => `${x.statusCode} ${x.statusCode === 200 ? x.body : why(JSON.parse(x.body))}`) ?? JSON.stringify(r.data).slice(0, 400));
    return r.data.map?.((x) => JSON.parse(x.body));
  };
  const raw = new Date().toISOString();
  await send('no tranches', null, null);
  await send('dates as the browser sends them', [[600, raw], [400, raw]], [[600, raw], [400, raw]]);
  await send('formatted dates, same tranches for both', [[600, today], [400, iso(30)]], [[600, today], [400, iso(30)]]);
  const made = await send('formatted dates, tranches in the proportion of each member', [[600, today], [400, iso(30)]], [[300, today], [200, iso(30)]]);
  const loans = made.map((m) => m.loanId), glim = made[0].glimId;
  const approve = await call('POST', `/loans/glimAccount/${glim}?command=approve`, { approvalFormData: loans.map((loanId, i) => ({ loanId, approvedLoanAmount: [1000, 500][i], approvedOnDate: today, expectedDisbursementDate: today, ...D })), glimPrincipal: 1500, locale: 'en' });
  console.log('approve for the group', approve.status, approve.status >= 300 ? why(approve.data) : '');
  const pay = await call('POST', `/loans/glimAccount/${glim}?command=disburse`, { actualDisbursementDate: today, ...D });
  console.log('disburse for the group', pay.status, pay.status >= 300 ? why(pay.data) : '');
  for (const id of loans) { const l = await ok('GET', `/loans/${id}?associations=all`); console.log('loan', id, l.status.value, 'principal', l.principal, 'disbursed', l.summary?.principalDisbursed, JSON.stringify(l.disbursementDetails?.map((d) => [d.principal, d.expectedDisbursementDate, d.actualDisbursementDate]))); }
});

await scenario('2 API: edit a recurring deposit to an amount that rounds to zero', async () => {
  const rd = (await ok('POST', '/recurringdepositproducts', { name: 'Monthly deposit', shortName: 'RDMO', description: 'x', currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4, interestCalculationType: 1, interestCalculationDaysInYearType: 365, accountingRule: 1, preClosurePenalApplicable: false, minDepositTerm: 1, minDepositTermTypeId: 2, depositAmount: 100, isMandatoryDeposit: false, allowWithdrawal: false, adjustAdvanceTowardsFuturePayments: false, charts: [{ fromDate: start, chartSlabs: [{ periodType: 2, fromPeriod: 1, annualInterestRate: 5, description: 'all' }], ...D }], ...D })).resourceId;
  const account = (await ok('POST', '/recurringdepositaccounts', { clientId: ids.asha, productId: rd, submittedOnDate: '2026-12-01', depositAmount: 100, mandatoryRecommendedDepositAmount: 100, depositPeriod: 12, depositPeriodFrequencyId: 2, recurringFrequency: 1, recurringFrequencyType: 2, expectedFirstDepositOnDate: '2026-12-01', isCalendarInherited: false, ...D })).savingsId;
  await ok('POST', `/recurringdepositaccounts/${account}?command=approve`, { approvedOnDate: '2026-12-01', ...D });
  await ok('POST', `/recurringdepositaccounts/${account}?command=activate`, { activatedOnDate: '2026-12-01', ...D });
  const t = (await ok('POST', `/recurringdepositaccounts/${account}/transactions?command=deposit`, { transactionDate: '2026-12-02', transactionAmount: 100, ...D })).resourceId;
  const r = await call('POST', `/recurringdepositaccounts/${account}/transactions/${t}?command=modify`, { transactionDate: '2026-12-02', transactionAmount: 0.001, ...D });
  console.log('modify 100 to 0.001', r.status, JSON.stringify(r.data).slice(0, 300));
  const after = await ok('GET', `/recurringdepositaccounts/${account}?associations=all`);
  console.log('balance', after.summary?.accountBalance, JSON.stringify(after.transactions?.map((x) => [x.id, x.amount, x.reversed])));
});
await call('POST', '/datatables', { datatableName: 'site_visit', apptableName: 'm_loan', multiRow: false, columns: [{ name: 'village', type: 'String', length: 50, mandatory: true }] }).then((r) => console.log('\ndata table', r.status, r.status >= 300 ? why(r.data) : ''));
await call('POST', '/entityDatatableChecks', { entity: 'm_loan', datatableName: 'site_visit', status: 100, productId: surveyed }).then((r) => console.log('data table check', r.status, r.status >= 300 ? why(r.data) : ''));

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
  await page.goto(base + '/#/login'); await page.goto(`${base}/#/${path}`); await page.waitForTimeout(2500); await product2(name);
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
const schedule = async () => { const t = (await page.locator('mifosx-loans-account-schedule-step').innerText()).replace(/\s+/g, ' '); return t.slice(0, 260); };

await scenario('3 GLIM: a product with tranches', async () => {
  await open(glim, 'House loan'); await step('TERMS'); await addTranche(600); await addTranche(400); await full('3-terms');
  await members([[ids.asha, 1000], [ids.bela, 500]]); const had = (await memberLoans()).length; await submit(); await full('3-after-submit');
  console.log('  new loans', (await memberLoans()).length - had);
});
await scenario('4 GLIM: change the product after the tranches', async () => {
  await open(glim, 'House loan'); await step('TERMS'); await addTranche(600); await product2('Seed loan'); await product2('House loan'); await step('TERMS');
  console.log('  tranche rows left', await page.locator('mifosx-loans-account-terms-step table tr.mat-mdc-row').filter({ visible: true }).count()); await full('4-terms');
});
await scenario('5 GLIM: change the product, which charges are applied', async () => {
  await open(glim, 'Seed loan'); await product2('Tool loan'); await step('CHARGES'); await full('5-charges');
  await members([[ids.asha, 1000], [ids.bela, 500]]); await submit();
  for (const l of (await memberLoans()).slice(-2)) { const x = await ok('GET', `/loans/${l.id}?associations=charges`); console.log('  saved loan', l.id, x.loanProductName, JSON.stringify(x.charges?.map((c) => [c.name, c.amount]))); }
});
await scenario('6 Single loan: change the product, which charges are applied', async () => {
  await open(single, 'Seed loan'); await product2('Tool loan'); await step('CHARGES'); console.log('  rows', (await page.locator('mifosx-loans-account-charges-step tr.mat-mdc-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')));
});
for (const [name, path] of [['7 Single loan: schedule after the principal changes', single], ['8 GLIM: schedule after the principal changes', glim]]) await scenario(name, async () => {
  await open(path, 'Tool loan'); if (path === glim) await members([[ids.asha, 1000]]);
  await step('REPAYMENT SCHEDULE'); await page.getByRole('button', { name: 'Generate Repayment Schedule' }).click(); await page.waitForTimeout(2500); const first = await schedule();
  await principal(2000); await step('REPAYMENT SCHEDULE'); const then = await schedule(); await full(name[0] + '-schedule');
  console.log('  same schedule still shown:', first === then, '\n ', then);
});
await scenario('9 Single loan: empty required data table field', async () => {
  await open(single, 'Surveyed loan'); await submit(); await full('9-datatable');
});
await browser.close();
