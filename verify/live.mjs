import { chromium } from 'playwright';
import fs from 'fs';
import { randomBytes } from 'crypto';
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const API = 'https://localhost:8443/fineract-provider/api/v1';
const call = async (method, path, body) => {
  const r = await fetch(API + path, { method, headers: { 'Fineract-Platform-TenantId': 'default', 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from('mifos:password').toString('base64') }, body: body && JSON.stringify(body) });
  const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const ok = async (...a) => { const r = await call(...a); if (r.status >= 300) throw new Error(`${a[0]} ${a[1]} ${r.status} ${JSON.stringify(r.data).slice(0, 900)}`); return r.data; };
const D = { locale: 'en', dateFormat: 'yyyy-MM-dd' }, start = '2026-01-05';
const client = async (firstname, lastname) => (await ok('POST', '/clients', { officeId: 1, legalFormId: 1, firstname, lastname, active: true, activationDate: start, submittedOnDate: start, ...D })).clientId;
const ids = { asha: await client('Asha', 'Rao'), bela: await client('Bela', 'Nair'), chitra: await client('Chitra', 'Das') };
const group = async (name, clientMembers) => (await ok('POST', '/groups', { name, officeId: 1, active: true, activationDate: start, submittedOnDate: start, clientMembers, ...D })).groupId;
const lotus = await group('Lotus farmers', Object.values(ids));
await ok('PUT', '/currencies', { currencies: ['USD', 'EUR'] });
const savingsProduct = (await ok('POST', '/savingsproducts', { name: 'Group savings', shortName: 'GSAV', currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, nominalAnnualInterestRate: 0, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4, interestCalculationType: 1, interestCalculationDaysInYearType: 365, accountingRule: 1, locale: 'en' })).resourceId;
async function gsim(applicationId, clients, activate) {
  const made = await ok('POST', '/savingsaccounts/gsim', { clientArray: clients.map((clientId, i) => ({ clientId, groupId: lotus, productId: savingsProduct, isGSIM: true, isParentAccount: i === 0, applicationId, ...(i === clients.length - 1 ? { lastApplication: true } : {}), submittedOnDate: '2026-12-01', monthDayFormat: 'dd MMMM', charges: [], ...D })) });
  if (activate) { await ok('POST', `/savingsaccounts/gsimcommands/${made.gsimId}?command=approve`, { approvedOnDate: '2026-12-01', ...D }); await ok('POST', `/savingsaccounts/gsimcommands/${made.gsimId}?command=activate`, { activatedOnDate: '2026-12-01', ...D }); }
  return (await ok('GET', `/groups/${lotus}/gsimaccounts`)).find((g) => g.gsimId === made.gsimId);
}
// The first GSIM account is active and Chitra is not in it. The second one is not approved yet.
const active = await gsim(501, [ids.asha, ids.bela], true), pending = await gsim(502, [ids.asha, ids.chitra], false);
console.log('GSIM', JSON.stringify([active, pending].map((g) => [g.gsimId, g.accountNumber, g.childGSIMAccounts.map((c) => [c.id, c.accountNo, c.displayName, c.status.value])])));
const own = Object.fromEntries(active.childGSIMAccounts.map((c) => [Number(/\((\d+)\)/.exec(c.displayName)[1]), c]));
const product = async (name, shortName, extra = {}) => (await ok('POST', '/loanproducts', { name, shortName, currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, principal: 1000, minPrincipal: 100, maxPrincipal: 5000, numberOfRepayments: 12, minNumberOfRepayments: 4, maxNumberOfRepayments: 24, repaymentEvery: 1, repaymentFrequencyType: 1, interestRatePerPeriod: 2, interestRateFrequencyType: 2, amortizationType: 1, interestType: 0, interestCalculationPeriodType: 1, transactionProcessingStrategyCode: 'mifos-standard-strategy', loanScheduleType: 'CUMULATIVE', accountingRule: 1, daysInYearType: 1, daysInMonthType: 1, isInterestRecalculationEnabled: false, locale: 'en', ...extra })).resourceId;
const weekly = await product('Weekly group loan', 'WGL'); await product('Euro group loan', 'EGL', { currencyCode: 'EUR' });
const options = (await ok('GET', `/loans/template?templateType=group&groupId=${lotus}&productId=${weekly}`)).accountLinkingOptions;
console.log('template accounts', JSON.stringify(options.map((o) => [o.id, o.accountNo, o.clientId, o.clientName])));
const loans = async () => (await ok('GET', '/loans?limit=200')).pageItems;
const linked = async (id) => (await ok('GET', `/loans/${id}?associations=linkedAccount`)).linkedAccount?.id;
let failed = 0; const check = (name, pass, got) => { console.log(pass ? 'PASS' : 'FAIL', name, pass ? '' : JSON.stringify(got)); if (!pass) failed++; };

fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
async function open(base, user = 'mifos', password = 'password') {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => console.log('  pageerror', e.message.slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  console', m.text().slice(0, 300)); });
  page.on('response', async (r) => { if (/batches|calculateLoanSchedule/.test(r.url())) { console.log('  request', r.status(), r.url().split('/v1')[1], r.request().postData()); console.log('  answer', (await r.text().catch(() => '')).slice(0, 700)); } });
  await page.goto(base + '/#/login');
  await page.locator('input[formcontrolname="username"]').fill(user);
  await page.locator('input[formcontrolname="password"]').fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL((x) => !x.href.includes('login'), { timeout: 45000 });
  await page.waitForTimeout(1500);
  return page;
}
const step = async (page, name) => { await page.locator('mat-step-header', { hasText: name }).click(); await page.waitForTimeout(900); };
const pick = async (page, select, option) => { await select.click(); await page.locator('mat-option', { hasText: option }).first().click(); await page.waitForTimeout(400); };
const full = (page, name) => page.screenshot({ path: `shots/${name}.png`, fullPage: true });
async function details(page, productName) {
  await pick(page, page.locator('mat-select[formcontrolname="productId"]'), productName); await page.waitForTimeout(2000);
  for (const control of ['submittedOnDate', 'expectedDisbursementDate']) {
    await page.locator(`mat-form-field:has(input[formcontrolname="${control}"]) mat-datepicker-toggle button`).click();
    await page.locator('.mat-calendar-body-today').click(); await page.waitForTimeout(500);
  }
}

const create = async (page, base) => { await page.goto(`${base}/#/groups/${lotus}/loans-accounts/glim-account/create`); await page.waitForTimeout(3000); };
const link = (page) => page.locator('mat-select[formcontrolname="linkAccountId"]');
const offered = async (page) => { await link(page).click(); await page.waitForTimeout(500); const all = (await page.locator('mat-option').allInnerTexts()).map((t) => t.trim()); await page.keyboard.press('Escape'); await page.waitForTimeout(400); return all; };
const row = (page, name) => page.locator('mifosx-loans-active-client-members tr.mat-mdc-row', { hasText: name });
const choose = async (page, name, amount) => { await row(page, name).locator('mat-checkbox input').check(); await row(page, name).locator('input[type="number"]').fill(String(amount)); };
const schedule = async (page) => { await step(page, 'REPAYMENT SCHEDULE'); const answer = page.waitForResponse((r) => /calculateLoanSchedule/.test(r.url())); await page.getByRole('button', { name: 'Generate Repayment Schedule' }).click(); const status = (await answer).status(); await page.waitForTimeout(1500); return status; };
const submit = async (page) => { await step(page, 'PREVIEW'); await page.waitForTimeout(600); await page.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' }).click(); await page.waitForTimeout(1500); };
try {
  const oldBase = 'http://localhost:4200', before = await open(oldBase);
  await create(before, oldBase); await details(before, 'Weekly group loan');
  const old = await offered(before); console.log('  before offers', old);
  check('before: the dropdown lists the member accounts', old.length === 2 && old.every((t) => !t.includes(`(${active.accountNumber})`)), old);
  await link(before).click(); await before.waitForTimeout(500); await full(before, 'before-1-dropdown'); await before.locator('mat-option').first().click(); await before.waitForTimeout(400);
  await step(before, 'Active Client Members'); await choose(before, 'Asha', 400); await choose(before, 'Bela', 600);
  console.log('  before schedule', await schedule(before));
  await submit(before); await full(before, 'before-2-refused');
  check('before: no linked GLIM application can be created', (await loans()).length === 0);
  await before.context().close();

  const base = 'http://localhost:4201', page = await open(base), errors = [];
  // Only a development build reports values that change while Angular checks the page.
  page.on('console', (m) => { if (m.type() === 'error' && /NG0/.test(m.text())) errors.push(m.text().slice(0, 400)); });
  await create(page, base); await details(page, 'Weekly group loan');
  const now = await offered(page); console.log('  after offers', now);
  check('the dropdown offers only the active GSIM account', now.length === 1 && now[0].includes(`(${active.accountNumber})`), now);
  await link(page).click(); await page.waitForTimeout(500); await full(page, 'after-1-dropdown'); await page.locator('mat-option').first().click(); await page.waitForTimeout(400);
  await page.locator('mat-checkbox[formcontrolname="createStandingInstructionAtDisbursement"] input').check();
  await step(page, 'Active Client Members'); await choose(page, 'Asha', 400); await choose(page, 'Bela', 600); await choose(page, 'Chitra', 500);
  const next = page.locator('mifosx-loans-active-client-members button', { hasText: 'Next' });
  check('each member shows their own account', (await row(page, 'Asha').innerText()).includes(own[ids.asha].accountNo) && (await row(page, 'Bela').innerText()).includes(own[ids.bela].accountNo));
  check('a selected member without an account is marked and blocks Next', (await row(page, 'Chitra').locator('.missing-account').count()) === 1 && (await next.isDisabled()));
  check('there is no preview while a member has no account', (await page.locator('mat-step-header', { hasText: 'PREVIEW' }).count()) === 0);
  await full(page, 'after-2-member-without-account');
  await row(page, 'Chitra').locator('mat-checkbox input').uncheck(); await page.waitForTimeout(400);
  check('Next works once every selected member has an account', await next.isEnabled()); await full(page, 'after-3-members');
  check('the schedule is calculated', (await schedule(page)) === 200);
  await submit(page); await page.waitForTimeout(3000); await full(page, 'after-4-created');
  const made = await loans(); console.log('  loans', JSON.stringify(made.map((l) => [l.id, l.clientName, l.loanType?.code, l.principal])), page.url());
  check('two loans are created and the GLIM account opens', made.length === 2 && /glim-account\/\d+/.test(page.url()), page.url());
  for (const l of made) check(`the loan of ${l.clientName} is linked to their own account`, (await linked(l.id)) === own[l.clientId].id, await linked(l.id));
  const first = made.find((l) => l.clientId === ids.asha), second = made.find((l) => l.clientId === ids.bela);
  await page.goto(`${base}/#/groups/${lotus}/loans-accounts/${first.id}/general`); await page.waitForTimeout(3000); await full(page, 'after-5-loan');
  // What the link is for: pay out into the member's savings and collect repayments from them.
  for (const l of made) {
    const day = (await ok('GET', `/loans/${l.id}`)).timeline.submittedOnDate.map((n) => String(n).padStart(2, '0')).join('-');
    await ok('POST', `/loans/${l.id}?command=approve`, { approvedOnDate: day, ...D });
    await ok('POST', `/loans/${l.id}?command=disburseToSavings`, { actualDisbursementDate: day, ...D });
  }
  const balance = async (id) => (await ok('GET', `/savingsaccounts/${own[id].id}`)).summary.accountBalance;
  check('each loan is paid out to its own member', (await balance(ids.asha)) === 400 && (await balance(ids.bela)) === 600, [await balance(ids.asha), await balance(ids.bela)]);
  const orders = await ok('GET', '/standinginstructions?limit=50&locale=en&dateFormat=yyyy-MM-dd');
  console.log('  standing instructions', JSON.stringify(orders.pageItems.map((o) => [o.fromClient?.displayName, o.fromAccount?.accountNo, o.toAccount?.accountNo])));
  check('each member has a standing instruction from their own account', made.every((l) => orders.pageItems.some((o) => o.fromAccount?.id === own[l.clientId].id && o.toAccount?.id === l.id)), orders.pageItems.length);

  await create(page, base); await details(page, 'Weekly group loan'); await pick(page, link(page), 'Group savings');
  await page.locator('mat-checkbox[formcontrolname="createStandingInstructionAtDisbursement"] input').check();
  await pick(page, page.locator('mat-select[formcontrolname="productId"]'), 'Euro group loan'); await page.waitForTimeout(2000);
  check('a product in another currency drops the GSIM account', !(await link(page).innerText()).includes('Group savings') && !(await page.locator('mat-checkbox[formcontrolname="createStandingInstructionAtDisbursement"] input').isChecked()) && (await offered(page)).length === 0);
  // A third GSIM account in which the account of Chitra was closed again.
  const third = await gsim(503, [ids.asha, ids.chitra], true), closed = third.childGSIMAccounts.find((c) => c.displayName.includes('Chitra'));
  await ok('POST', `/savingsaccounts/${closed.id}?command=close`, { closedOnDate: '2026-12-02', withdrawBalance: false, postInterestValidationOnClosure: false, ...D });
  await create(page, base); await page.reload(); await page.waitForTimeout(3000); await details(page, 'Weekly group loan'); await pick(page, link(page), `(${third.accountNumber})`);
  await step(page, 'Active Client Members'); await choose(page, 'Asha', 100); await choose(page, 'Chitra', 100);
  check('a closed member account is not used', (await row(page, 'Asha').locator('.missing-account').count()) === 0 && (await row(page, 'Chitra').locator('.missing-account').count()) === 1 && !(await row(page, 'Chitra').innerText()).includes(closed.accountNo));
  await create(page, base); await page.reload(); await page.waitForTimeout(3000); await details(page, 'Weekly group loan');
  await step(page, 'Active Client Members'); await choose(page, 'Asha', 300); await choose(page, 'Chitra', 200);
  check('without a link there is no account column', (await page.locator('.mat-column-linkedAccount').count()) === 0); await full(page, 'after-6-not-linked');
  await submit(page); await page.waitForTimeout(3000);
  const plain = (await loans()).filter((l) => !made.some((m) => m.id === l.id));
  check('an application without a link still works', plain.length === 2 && (await Promise.all(plain.map((l) => linked(l.id)))).every((x) => x === undefined), plain.length);
  check('development build reports no Angular errors', errors.length === 0, errors);
} catch (e) {
  failed++; console.log('ERROR', e.message);
  let i = 0; for (const c of browser.contexts()) for (const p of c.pages()) { await p.screenshot({ path: `shots/error-${i++}.png`, fullPage: true }); console.log((await p.locator('body').innerText()).slice(0, 2500)); }
}
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
