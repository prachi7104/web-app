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
const lotus = await group('Lotus farmers', Object.values(ids)), plain = await group('No meeting yet', [ids.asha]);
await ok('POST', `/groups/${lotus}/calendars`, { title: 'Lotus meeting', typeId: 1, startDate: '2026-12-02', repeating: true, frequency: 2, interval: 1, repeatsOnDay: 3, ...D });
const code = (await ok('GET', '/codes')).find((c) => c.name === 'LoanPurpose').id;
for (const name of ['Seeds', 'Sewing machine']) await ok('POST', `/codes/${code}/codevalues`, { name, position: 1, isActive: true });
const savingsProduct = (await ok('POST', '/savingsproducts', { name: 'Everyday savings', shortName: 'EVRY', currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, nominalAnnualInterestRate: 0, interestCompoundingPeriodType: 1, interestPostingPeriodType: 4, interestCalculationType: 1, interestCalculationDaysInYearType: 365, accountingRule: 1, locale: 'en' })).resourceId;
const savings = (await ok('POST', '/savingsaccounts', { clientId: ids.bela, productId: savingsProduct, submittedOnDate: '2026-12-01', ...D })).savingsId;
await ok('POST', `/savingsaccounts/${savings}?command=approve`, { approvedOnDate: '2026-12-01', ...D });
await ok('POST', `/savingsaccounts/${savings}?command=activate`, { activatedOnDate: '2026-12-01', ...D });
const product = async (name, shortName, extra = {}) => (await ok('POST', '/loanproducts', { name, shortName, currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 0, principal: 1000, minPrincipal: 100, maxPrincipal: 5000, numberOfRepayments: 12, minNumberOfRepayments: 4, maxNumberOfRepayments: 24, repaymentEvery: 1, repaymentFrequencyType: 1, interestRatePerPeriod: 2, interestRateFrequencyType: 2, amortizationType: 1, interestType: 0, interestCalculationPeriodType: 1, transactionProcessingStrategyCode: 'mifos-standard-strategy', loanScheduleType: 'CUMULATIVE', accountingRule: 1, daysInYearType: 1, daysInMonthType: 1, isInterestRecalculationEnabled: false, locale: 'en', ...extra })).resourceId;
const weekly = await product('Weekly group loan', 'WGL');
const cycleTerms = { minInterestRatePerPeriod: 1, maxInterestRatePerPeriod: 5, useBorrowerCycle: true, principalVariationsForBorrowerCycle: [{ valueConditionType: 2, borrowerCycleNumber: 1, minValue: 100, maxValue: 9000, defaultValue: 3000 }, { valueConditionType: 3, borrowerCycleNumber: 1, minValue: 100, maxValue: 9000, defaultValue: 3000 }], interestRateVariationsForBorrowerCycle: [], numberOfRepaymentVariationsForBorrowerCycle: [] };
const cycle = await product('Growing loan', 'GROW', { minInterestRatePerPeriod: 1, maxInterestRatePerPeriod: 5, includeInBorrowerCycle: true });
// Asha already had one loan of the growing product.
const setup = (productId) => ({ clientId: ids.asha, productId, loanType: 'individual', principal: 1000, loanTermFrequency: 12, loanTermFrequencyType: 1, numberOfRepayments: 12, repaymentEvery: 1, repaymentFrequencyType: 1, interestRatePerPeriod: 2, amortizationType: 1, interestType: 0, interestCalculationPeriodType: 1, transactionProcessingStrategyCode: 'mifos-standard-strategy', submittedOnDate: '2026-12-01', expectedDisbursementDate: '2026-12-01', charges: [], isEqualAmortization: false, ...D });
for (const id of [cycle]) { const r = await call('POST', '/loans', setup(id)); console.log('setup loan on product', id, r.status, JSON.stringify(r.data).slice(0, 300)); if (id === weekly && r.data.loanId) await ok('DELETE', `/loans/${r.data.loanId}`); }
const first = (await ok('GET', `/clients/${ids.asha}/accounts`)).loanAccounts?.[0]?.id;
if (first) await ok('POST', `/loans/${first}?command=approve`, { approvedOnDate: '2026-12-01', ...D });
if (first) await ok('POST', `/loans/${first}?command=disburse`, { actualDisbursementDate: '2026-12-01', ...D });
// Fineract fails on the first loan of a client while a product uses the cycle, so it is switched on after that loan.
await ok('PUT', `/loanproducts/${cycle}`, { ...cycleTerms, locale: 'en' });
console.log('cycle terms', JSON.stringify((await ok('GET', `/loans/template?templateType=jlgbulk&groupId=${lotus}&productId=${cycle}`)).memberVariations));
const loans = async () => (await ok('GET', '/loans?limit=200')).pageItems.filter((l) => l.group && l.id !== first);
const show = (l) => ({ id: l.id, type: l.loanType?.code, client: l.clientName, group: l.group?.name, principal: l.principal ?? l.proposedPrincipal, repayments: l.numberOfRepayments, term: l.termFrequency, rate: l.interestRatePerPeriod, purpose: l.loanPurposeName, externalId: l.externalId, meeting: l.meeting?.title, status: l.status?.value });
const detail = async (id) => ({ ...show(await ok('GET', `/loans/${id}`)), linked: (await ok('GET', `/loans/${id}?associations=linkedAccount,meeting`)).linkedAccount?.accountNo, due: (await ok('GET', `/loans/${id}?associations=repaymentSchedule`)).repaymentSchedule.periods.slice(1, 4).map((p) => p.dueDate.join('-')) });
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
async function fromMenu(page, base, id, shot) {
  await page.goto(`${base}/#/groups/${id}/general`); await page.waitForTimeout(2500);
  await page.locator('mifosx-groups-view button[aria-haspopup="menu"]').first().click();
  await page.getByRole('menuitem', { name: 'Applications' }).click();
  await page.waitForTimeout(600);
  if (shot) await page.screenshot({ path: `shots/${shot}` });
  await page.getByRole('menuitem', { name: 'Bulk JLG Loan Application' }).click();
  await page.waitForTimeout(2500);
}
const step = async (page, name) => { await page.locator('mat-step-header', { hasText: name }).click(); await page.waitForTimeout(900); };
const pick = async (page, select, option) => { await select.click(); await page.locator('mat-option', { hasText: option }).first().click(); await page.waitForTimeout(400); };
const full = (page, name) => page.screenshot({ path: `shots/${name}.png`, fullPage: true });
const member = (page, id) => page.getByTestId(`jlg-member-${id}`);
async function details(page, productName) {
  await pick(page, page.locator('mat-select[formcontrolname="productId"]'), productName); await page.waitForTimeout(2000);
  for (const control of ['submittedOnDate', 'expectedDisbursementDate']) {
    await page.locator(`mat-form-field:has(input[formcontrolname="${control}"]) mat-datepicker-toggle button`).click();
    await page.locator('.mat-calendar-body-today').click(); await page.waitForTimeout(500);
  }
}
try {
  const before = await open('http://localhost:4200');
  await fromMenu(before, 'http://localhost:4200', lotus, 'before-menu.png');
  await full(before, 'before-after-click');
  check('before: the menu entry does nothing', before.url().endsWith(`/groups/${lotus}/general`), before.url());
  await before.context().close();

  const base = 'http://localhost:4201', page = await open(base);
  await fromMenu(page, base, lotus);
  check('after: the menu entry opens the application', page.url().endsWith('/loans-accounts/bulk-jlg-loans/create'), page.url());
  check('no meeting note for a group with a meeting', (await page.getByTestId('no-meeting').count()) === 0);
  await details(page, 'Weekly group loan');
  await full(page, 'after-1-details');
  const visible = (sel) => page.locator(sel).filter({ visible: true }).count();
  check('details do not ask for one external id or savings account', (await visible('mifosx-loans-account-details-step [formcontrolname="externalId"], mifosx-loans-account-details-step [formcontrolname="linkAccountId"]')) === 0);
  await step(page, 'TERMS');
  await page.locator('mat-checkbox[formcontrolname="syncRepaymentsWithMeeting"] input').check();
  await full(page, 'after-2-terms');
  await step(page, 'Client Members');
  const next = page.locator('mifosx-bulk-jlg-members button', { hasText: 'Next' });
  check('Next waits for a member', await next.isDisabled());
  await member(page, ids.asha).locator('mat-checkbox input').check(); await member(page, ids.bela).locator('mat-checkbox input').check();
  const bela = member(page, ids.bela), asha = member(page, ids.asha);
  check('members start with the terms', (await asha.locator('[formcontrolname="principal"]').inputValue()) === '1000', await asha.locator('[formcontrolname="principal"]').inputValue());
  await pick(page, asha.locator('mat-select[formcontrolname="loanPurposeId"]'), 'Seeds');
  await asha.locator('[formcontrolname="externalId"]').fill('jlg-asha');
  await pick(page, bela.locator('mat-select[formcontrolname="loanPurposeId"]'), 'Sewing machine');
  await bela.locator('[formcontrolname="principal"]').fill('6000'); await bela.locator('[formcontrolname="principal"]').blur(); await page.waitForTimeout(300);
  check('a principal above the product maximum blocks Next', await next.isDisabled());
  console.log('  message:', (await bela.locator('mat-error').allInnerTexts()).join('|')); await full(page, 'after-3-members-limit');
  await bela.locator('[formcontrolname="principal"]').fill('800'); await bela.locator('[formcontrolname="numberOfRepayments"]').fill('8');
  await bela.locator('[formcontrolname="externalId"]').fill('jlg-asha');
  await bela.locator('mat-select[formcontrolname="linkAccountId"]').click(); const options = await page.locator('mat-option').allInnerTexts(); console.log('  savings of Bela', options);
  await page.locator('mat-option', { hasText: 'Everyday savings' }).click(); await page.waitForTimeout(400);
  await full(page, 'after-3-members');
  await next.click(); await page.waitForTimeout(700);
  await full(page, 'after-4-charges');
  await step(page, 'REPAYMENT SCHEDULE');
  await pick(page, page.locator('.member-select mat-select').filter({ visible: true }), 'Bela');
  await page.getByRole('button', { name: 'Generate Repayment Schedule' }).click(); await page.waitForTimeout(3000);
  await full(page, 'after-5-schedule');
  const rows = () => page.locator('mifosx-loans-account-schedule-step tbody tr').count(), generate = page.getByRole('button', { name: 'Generate Repayment Schedule' });
  const principal = async (value) => { await step(page, 'Client Members'); await bela.locator('[formcontrolname="principal"]').fill(value); await step(page, 'REPAYMENT SCHEDULE'); };
  const drawn = await rows(); await step(page, 'PREVIEW'); await step(page, 'REPAYMENT SCHEDULE');
  check('the schedule stays while the terms stay the same', drawn > 0 && (await rows()) === drawn, [drawn, await rows()]);
  await principal('900'); check('another principal removes the schedule', (await rows()) === 0, await rows()); await full(page, 'after-5b-schedule-removed');
  let letGo; const slow = new Promise((done) => (letGo = done)); let asked = 0;
  await page.route('**/loans?command=calculateLoanSchedule', async (route) => { asked++; const answer = await route.fetch(); await slow; await route.fulfill({ response: answer }).catch(() => undefined); });
  await generate.click(); await page.waitForTimeout(1500); await principal('800'); letGo(); await page.waitForTimeout(2000);
  check('a slow answer for the earlier principal is not shown', asked === 1 && (await rows()) === 0, [asked, await rows()]);
  await page.unroute('**/loans?command=calculateLoanSchedule'); await generate.click(); await page.waitForTimeout(2500);
  check('the schedule can be calculated again', (await rows()) === drawn, [drawn, await rows()]);
  await step(page, 'PREVIEW'); await page.waitForTimeout(800);
  console.log('  table', (await page.getByTestId('jlg-loans').innerText()).replace(/\s+/g, ' '));
  await page.getByTestId('jlg-loans').evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(400);
  await full(page, 'after-6-preview');

  const submit = page.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' });
  await page.locator('mifosx-loans-account-preview-step button', { hasText: 'Cancel' }).scrollIntoViewIfNeeded();
  await submit.click();
  const alert = page.locator('mat-snack-bar-container').first(); await alert.waitFor(); await page.screenshot({ path: 'shots/after-7-refused.png' });
  const reason = (await alert.innerText()).replace(/\s+/g, ' '); check('the refusal names the member and the reason', /^Bela Nair: .*already registered/.test(reason), reason); console.log('  alert:', reason);
  await page.waitForTimeout(3000);
  check('same external id twice: no member gets a loan', (await loans()).length === 0, (await loans()).map(show));
  check('same external id twice: stays on the page', page.url().endsWith('/bulk-jlg-loans/create'), page.url());
  await step(page, 'Client Members'); await bela.locator('[formcontrolname="externalId"]').fill('jlg-bela');
  // The loans are created, but the page of the group takes long to load.
  let arrive; const loading = new Promise((done) => (arrive = done)), batches = []; page.on('request', (q) => { if (q.url().includes('/batches')) batches.push(q.url()); });
  const groupData = (url) => url.pathname.includes(`/groups/${lotus}`); await page.route(groupData, async (route) => { await loading; await route.continue(); });
  await step(page, 'PREVIEW'); await submit.click(); await page.waitForTimeout(3500);
  const waiting = (await loans()).length === 2 && page.url().endsWith('/bulk-jlg-loans/create');
  check('created, while the group page is loading: Submit stays disabled', waiting && (await submit.isDisabled()), { waiting, url: page.url() });
  await submit.evaluate((b) => { b.click(); b.disabled = false; b.click(); }); await page.waitForTimeout(1500);
  check('created, while the group page is loading: not sent again', batches.length === 1 && (await loans()).length === 2, batches); arrive(); await page.waitForTimeout(5000);
  check('after creating, opens the group', page.url().endsWith(`/groups/${lotus}/general`), page.url());
  await full(page, 'after-8-group');
  const made = await Promise.all((await loans()).map((l) => detail(l.id))); console.log('  loans', JSON.stringify(made, null, 1));
  const a = made.find((l) => l.client === 'Asha Rao'), b = made.find((l) => l.client === 'Bela Nair');
  check('two loans, none for the member not picked', made.length === 2);
  check('both are JLG loans of the group', made.every((l) => /jlg/i.test(l.type) && l.group === 'Lotus farmers'));
  check('Asha has the shared terms', a?.principal === 1000 && a.repayments === 12 && a.term === 12 && a.purpose === 'Seeds' && a.externalId === 'jlg-asha' && !a.linked, a);
  check('Bela has their own terms', b?.principal === 800 && b.repayments === 8 && b.term === 8 && b.purpose === 'Sewing machine' && b.externalId === 'jlg-bela' && !!b.linked, b);
  check('repayments fall on the meeting day', made.every((l) => l.due.every((d) => new Date(d.split('-').map((n) => n.padStart(2, '0')).join('-')).getUTCDay() === 3)), made.map((l) => l.due));
  await page.goto(`${base}/#/clients/${ids.bela}/general`); await page.waitForTimeout(3000); await full(page, 'after-9-client');

  await fromMenu(page, base, lotus); await details(page, 'Growing loan'); await step(page, 'Client Members');
  for (const id of [ids.asha, ids.bela]) await member(page, id).locator('mat-checkbox input').check();
  const cycles = [await asha.locator('[formcontrolname="principal"]').inputValue(), await bela.locator('[formcontrolname="principal"]').inputValue()];
  check('second borrower cycle proposes its own principal', cycles[0] === '3000' && cycles[1] === '1000', cycles); await full(page, 'after-10-cycle');

  // Only a development build reports values that change while Angular checks the page.
  const devBase = 'http://localhost:4202', dev = await open(devBase), errors = [];
  dev.on('console', (m) => { if (m.type() === 'error' && /NG0/.test(m.text())) errors.push(m.text().slice(0, 400)); });
  await fromMenu(dev, devBase, lotus); await details(dev, 'Weekly group loan');
  await step(dev, 'TERMS'); const amount = dev.locator('mifosx-loans-account-terms-step mifosx-input-amount input').first(); await amount.click(); await dev.keyboard.press('Control+A'); await dev.keyboard.type('900'); await dev.locator('mifosx-loans-account-terms-step mifosx-input-amount input').first().blur(); await dev.waitForTimeout(500); await full(dev, 'dev-terms'); console.log('  dev terms', (await dev.locator('mifosx-loans-account-terms-step').innerText()).replace(/\s+/g, ' ').slice(0, 600), 'errors', await dev.locator('mat-error').allInnerTexts(), 'invalid', await dev.locator('mifosx-loans-account-terms-step .ng-invalid').evaluateAll((x) => x.map((e) => e.getAttribute('formcontrolname') || e.tagName)));
  await step(dev, 'Client Members'); await member(dev, ids.asha).locator('mat-checkbox input').check(); console.log('  dev principal from Terms', await member(dev, ids.asha).locator('[formcontrolname="principal"]').inputValue());
  await member(dev, ids.asha).locator('[formcontrolname="principal"]').fill('700');
  await step(dev, 'REPAYMENT SCHEDULE'); await dev.getByRole('button', { name: 'Generate Repayment Schedule' }).click(); await dev.waitForTimeout(2500);
  await step(dev, 'PREVIEW'); await step(dev, 'DETAILS'); await pick(dev, dev.locator('mat-select[formcontrolname="productId"]'), 'Growing loan'); await dev.waitForTimeout(2000);
  check('development build reports no Angular errors', errors.length === 0, errors); await dev.context().close();

  // Bela has no earlier loan, on which Fineract itself fails, so only Asha applies.
  await member(page, ids.bela).locator('mat-checkbox input').first().uncheck();
  await step(page, 'PREVIEW'); const had = (await loans()).length; await submit.click(); await page.waitForTimeout(3500);
  const third = (await loans()).length; check('a repeat borrower gets a loan with the terms of the cycle', third === had + 1, third);

  // A user who may apply but not approve their own command.
  const config = (await ok('GET', '/configurations')).globalConfiguration.find((c) => c.name === 'maker-checker');
  await ok('PUT', `/configurations/${config.id}`, { enabled: true }); await ok('PUT', '/permissions', { permissions: { CREATE_LOAN: true } });
  const role = (await ok('POST', '/roles', { name: 'Loan officer', description: 'Applies for loans' })).resourceId;
  await ok('PUT', `/roles/${role}/permissions`, { permissions: { ALL_FUNCTIONS_READ: true, CREATE_LOAN: true } });
  const secret = 'T9!' + randomBytes(12).toString('hex').replace(/(.)(?=\1)/g, '$1-') + 'Zq';
  await ok('POST', '/users', { username: 'officer', firstname: 'Loan', lastname: 'Officer', officeId: 1, roles: [role], sendPasswordToEmail: false, password: secret, repeatPassword: secret });
  const officer = await open(base, 'officer', secret);
  await fromMenu(officer, base, lotus); await details(officer, 'Weekly group loan'); await step(officer, 'Client Members');
  for (const id of [ids.asha, ids.bela]) await member(officer, id).locator('mat-checkbox input').check();
  await step(officer, 'PREVIEW'); await officer.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' }).click(); await officer.waitForTimeout(1200);
  await officer.screenshot({ path: 'shots/after-11-maker-checker.png' });
  console.log('  maker-checker', officer.url(), '|', (await officer.locator('.cdk-overlay-container').innerText()).replace(/\s+/g, ' ').slice(0, 300));
  const queue = async () => (await ok('GET', '/makercheckers')).filter((w) => w.actionName === 'CREATE').length;
  check('maker-checker, two members: refused, nothing created or queued', (await loans()).length === third && (await queue()) === 0 && officer.url().endsWith('/bulk-jlg-loans/create'));
  await officer.waitForTimeout(3500); await step(officer, 'Client Members'); await member(officer, ids.bela).locator('mat-checkbox input').first().uncheck();
  await step(officer, 'PREVIEW'); await officer.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' }).click(); await officer.waitForTimeout(1200);
  const said = (await officer.locator('.cdk-overlay-container').innerText()).replace(/\s+/g, ' '); await officer.waitForTimeout(1500);
  console.log('  maker-checker one member:', said, '|', officer.url(), '| loans', (await loans()).length - third, 'queued', await queue());
  check('maker-checker, one member: says sent for approval only when it is queued', /approval/i.test(said) === ((await queue()) === 1), said);
  const single = await fetch(API + '/loans?limit=1', { headers: { 'Fineract-Platform-TenantId': 'default', Authorization: 'Basic ' + Buffer.from('officer:' + secret).toString('base64') } }); console.log('  maker-checker officer reads loans', single.status);

  await fromMenu(page, base, lotus); await details(page, 'Weekly group loan'); await step(page, 'Client Members'); await asha.locator('mat-checkbox input').check();
  await step(page, 'PREVIEW'); await page.getByTestId('jlg-loans').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400);
  await page.locator('mifosx-loans-account-preview-step button', { hasText: 'Cancel' }).click(); await page.waitForTimeout(2500);
  check('Cancel opens the group', page.url().includes(`/groups/${lotus}/general`), page.url());

  await page.goto(`${base}/#/groups/${plain}/loans-accounts/bulk-jlg-loans/create`); await page.waitForTimeout(3000);
  check('a group without a meeting gets a hint', (await page.getByTestId('no-meeting').count()) === 1); await full(page, 'after-12-no-meeting');

  // Attach Meeting needs CREATE_CALENDAR, as in the menu of the group.
  const hint = async (permissions) => {
    await ok('PUT', `/roles/${role}/permissions`, { permissions });
    const user = await open(base, 'officer', secret); await user.goto(`${base}/#/groups/${plain}/loans-accounts/bulk-jlg-loans/create`); await user.waitForTimeout(3000);
    const links = await user.getByTestId('no-meeting').locator('a').count(); await user.context().close(); return links;
  };
  const wrong = await hint({ CREATE_MEETING: true }), right = await hint({ CREATE_MEETING: false, CREATE_CALENDAR: true });
  check('Attach Meeting link follows CREATE_CALENDAR', wrong === 0 && right === 1, { wrong, right });

  // Fineract creates the loans, but its answer never reaches the browser.
  await ok('PUT', '/permissions', { permissions: { CREATE_LOAN: false } }); await ok('PUT', `/configurations/${config.id}`, { enabled: false });
  const lost = await open(base); await fromMenu(lost, base, lotus); await details(lost, 'Weekly group loan'); await step(lost, 'Client Members');
  for (const id of [ids.asha, ids.bela]) await member(lost, id).locator('mat-checkbox input').check();
  await step(lost, 'PREVIEW'); const start = (await loans()).length, sent = []; let release; const held = new Promise((r) => (release = r));
  await lost.route('**/batches**', async (route) => { sent.push(route.request().url()); const answer = await route.fetch(); console.log('  lost answer was', answer.status(), (await answer.text()).slice(0, 120)); await held; await route.abort('connectionreset'); });
  const send = lost.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' });
  await send.evaluate((b) => { b.click(); b.click(); b.click(); }); await lost.waitForTimeout(2500);
  check('three quick clicks send one transactional batch', sent.length === 1 && sent[0].endsWith('/batches?enclosingTransaction=true'), sent);
  check('Submit is disabled while the answer is awaited', await send.isDisabled());
  await lost.evaluate((id) => { location.hash = `#/groups/${id}/general`; }, lotus); await lost.waitForTimeout(1500);
  check('leaving is refused while the answer is awaited', lost.url().endsWith('/bulk-jlg-loans/create'), lost.url());
  release(); await lost.waitForTimeout(2000);
  check('a lost answer: warns that the loans may exist', (await lost.getByTestId('outcome-unknown').count()) === 1);
  await send.evaluate((b) => b.click()); await lost.waitForTimeout(1000);
  check('a lost answer: not sent again, loans created once', (await send.isDisabled()) && sent.length === 1 && (await loans()).length === start + 2, { sent: sent.length, loans: (await loans()).length - start });
  await lost.getByTestId('outcome-unknown').scrollIntoViewIfNeeded(); await lost.screenshot({ path: 'shots/after-13-lost-answer.png' });
  await lost.getByTestId('outcome-unknown').locator('a').click(); await lost.waitForTimeout(2000);
  check('a lost answer: the link opens the group', lost.url().includes(`/groups/${lotus}/general`), lost.url());

  // Another product brings its own charges, not those of the product picked first.
  const fee = async (name, amount) => (await ok('POST', '/charges', { name, amount, currencyCode: 'USD', chargeAppliesTo: 1, chargeTimeType: 1, chargeCalculationType: 1, chargePaymentMode: 0, active: true, locale: 'en' })).resourceId;
  const seedFee = await fee('Seed fee', 5), toolFee = await fee('Tool fee', 7);
  await product('Seed loan', 'SEED', { charges: [{ id: seedFee }] }); await product('Tool loan', 'TOOL', { charges: [{ id: toolFee }] }); await product('Free loan', 'FREE');
  const shownFees = async () => { await step(page, 'CHARGES'); return (await page.locator('mifosx-loans-account-charges-step').innerText()).match(/(Seed|Tool) fee/g) ?? []; };
  const change = async (name) => { await step(page, 'DETAILS'); await pick(page, page.locator('mat-select[formcontrolname="productId"]'), name); await page.waitForTimeout(2000); };
  await fromMenu(page, base, lotus); await details(page, 'Seed loan'); const seedFees = await shownFees();
  await change('Free loan'); const freeFees = await shownFees(); await change('Seed loan'); await change('Tool loan'); const toolFees = await shownFees(); await full(page, 'after-14-charges-of-the-new-product');
  check('Charges step follows the product', JSON.stringify([seedFees, freeFees, toolFees]) === '[["Seed fee"],[],["Tool fee"]]', [seedFees, freeFees, toolFees]);
  await step(page, 'Client Members'); await asha.locator('mat-checkbox input').check(); const known = (await loans()).map((l) => l.id);
  await step(page, 'PREVIEW'); await submit.click(); await page.waitForTimeout(3500);
  const added = (await loans()).filter((l) => !known.includes(l.id)), fees = added.length === 1 ? ((await ok('GET', `/loans/${added[0].id}?associations=charges`)).charges ?? []).map((c) => c.name) : [];
  check('the loan has only the charge of the new product', added.length === 1 && fees.join() === 'Tool fee', { added: added.length, fees });

  // Tranches belong to the principal of the product they were entered for.
  const tranches = { multiDisburseLoan: true, maxTrancheCount: 3, outstandingLoanBalance: 9000 };
  await product('Stage loan one', 'STG1', tranches); await product('Stage loan two', 'STG2', { ...tranches, principal: 3000 });
  const trancheRows = async () => { await step(page, 'TERMS'); return page.locator('mifosx-loans-account-terms-step td.mat-column-principal').filter({ visible: true }).count(); };
  await fromMenu(page, base, lotus); await details(page, 'Stage loan one'); await step(page, 'TERMS');
  await page.locator('mifosx-loans-account-terms-step button:has(fa-icon[icon="plus-circle"]), mifosx-loans-account-terms-step button:has(svg[data-icon="circle-plus"])').first().click();
  await page.locator('mat-dialog-container input[type="number"]').fill('400'); await page.locator('mat-dialog-container mat-dialog-actions button').last().click(); await page.waitForTimeout(800);
  const entered = await trancheRows(); await change('Stage loan two'); const left = await trancheRows();
  check('tranches of the previous product are gone', entered === 1 && left === 0, [entered, left]);

  // A date format that reads differently the other way round, and a data table that Fineract requires for the product.
  const due = await ok('POST', '/charges', { name: 'Visit fee', amount: 9, currencyCode: 'USD', chargeAppliesTo: 1, chargeTimeType: 2, chargeCalculationType: 1, chargePaymentMode: 0, active: true, locale: 'en' });
  const surveyed = await product('Visited loan', 'VISIT', { charges: [{ id: due.resourceId }] });
  await ok('POST', '/datatables', { datatableName: 'jlg_visit', apptableName: 'm_loan', multiRow: false, columns: [{ name: 'village', type: 'String', length: 50, mandatory: true }, { name: 'visited', type: 'Boolean', mandatory: true }, { name: 'answers', type: 'Json', mandatory: false }] });
  await ok('POST', '/entityDatatableChecks', { entity: 'm_loan', status: 100, datatableName: 'jlg_visit', productId: surveyed });
  const v = await open(base); await v.evaluate(() => localStorage.setItem('mifosXDateFormat', JSON.stringify('dd/MM/yyyy'))); await v.reload(); await v.waitForTimeout(2500);
  const sentBatches = []; v.on('request', (q) => { if (q.url().includes('/batches')) sentBatches.push(q.postData()); });
  await fromMenu(v, base, lotus); await details(v, 'Visited loan');
  await step(v, 'Client Members'); for (const id of [ids.asha, ids.bela]) await member(v, id).locator('mat-checkbox input').first().check();
  const now = new Date(), nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1), month = nextMonth.getMonth() + 1, mm = String(month).padStart(2, '0');
  const setDue = async (day, forward) => {
    await step(v, 'CHARGES'); await v.getByRole('button', { name: 'Edit Charge Date' }).click(); await v.locator('mat-dialog-container mat-datepicker-toggle button').click();
    if (forward) await v.locator('.mat-calendar-next-button').click();
    await v.waitForTimeout(400); await v.locator('.mat-calendar-body-cell', { hasText: new RegExp(`^\\s*${day}\\s*$`) }).click(); await v.waitForTimeout(400);
    await v.locator('mat-dialog-container mat-dialog-actions button').last().click(); await v.waitForTimeout(700);
    return (await v.locator('mifosx-loans-account-charges-step td.mat-column-date').first().innerText()).trim();
  };
  const late = await setDue(15, true); check('the picked due date is shown', late.startsWith(`15/${mm}/${nextMonth.getFullYear()}`), late);
  await step(v, 'REPAYMENT SCHEDULE'); await v.getByRole('button', { name: 'Generate Repayment Schedule' }).click(); await v.waitForTimeout(3000);
  check('the schedule is calculated with a due date on day 15', (await v.locator('mifosx-loans-account-schedule-step tbody tr').count()) > 0);
  const early = await setDue(5, false); check('another due date is shown', early.startsWith(`05/${mm}/${nextMonth.getFullYear()}`), early);
  const sendVisit = v.locator('mifosx-loans-account-preview-step button', { hasText: 'Submit' }), before3 = (await loans()).map((l) => l.id);
  const village = v.locator('mifosx-loans-account-datatable-step input[matinput]').first(), answers = v.locator('mifosx-loans-account-datatable-step textarea').first();
  await step(v, 'PREVIEW'); await sendVisit.click(); await v.waitForTimeout(1200);
  check('an empty required field: nothing sent, its step is open', sentBatches.length === 0 && (await village.isVisible()) && (await v.getByText('This field is required').filter({ visible: true }).count()) === 1, sentBatches);
  await full(v, 'after-15-datatable-required');
  await village.fill('Rampur'); await answers.fill('{'); await step(v, 'PREVIEW'); await sendVisit.click(); await v.waitForTimeout(1200);
  check('invalid JSON: nothing sent, its step is open', sentBatches.length === 0 && (await answers.isVisible()), sentBatches);
  await answers.fill('{"rooms": 2}'); await step(v, 'PREVIEW'); await sendVisit.click(); await v.waitForTimeout(5000);
  const visited = (await loans()).filter((l) => !before3.includes(l.id));
  check('corrected: both loans are created', visited.length === 2 && sentBatches.length === 1 && v.url().endsWith(`/groups/${lotus}/general`), { visited: visited.length, sent: sentBatches.length, url: v.url() });
  for (const l of visited) {
    const fee = (await ok('GET', `/loans/${l.id}?associations=charges`)).charges?.[0], rows = JSON.stringify(await ok('GET', `/datatables/jlg_visit/${l.id}`));
    console.log('  data table', rows);
    check(`${l.clientName}: due on the picked day`, JSON.stringify(fee?.dueDate) === JSON.stringify([nextMonth.getFullYear(), month, 5]), fee?.dueDate);
    check(`${l.clientName}: data table saved`, /Rampur/.test(rows) && /rooms/.test(rows) && /false/.test(rows), rows);
  }
} catch (e) {
  failed++; console.log('ERROR', e.message);
  let i = 0; for (const c of browser.contexts()) for (const p of c.pages()) { await p.screenshot({ path: `shots/error-${i++}.png`, fullPage: true }); console.log((await p.locator('body').innerText()).slice(0, 2500)); }
}
await browser.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
