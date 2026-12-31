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
const D = { locale: 'en', dateFormat: 'yyyy-MM-dd' };
const today = '2026-12-01';
const codes = (await ok('GET', '/permissions')).map((p) => p.code);
const W = ['APPROVE', 'REJECT', 'UPDATE', 'DISBURSE', 'APPROVALUNDO', 'DISBURSALUNDO', 'DELETE'];
const wc = [...W.map((a) => a + '_WORKINGCAPITALLOAN'), 'ADJUST_WORKINGCAPITALLOANTRANSACTION', 'UNDO_WORKINGCAPITALLOANTRANSACTION', 'UNDOWRITEOFF_WORKINGCAPITALLOAN', 'CREATE_WC_DELINQUENCY_RESET'];
const term = [...W.map((a) => a + '_LOAN'), 'ADJUST_LOAN'];
const absent = ['ADJUST_WORKINGCAPITALLOAN', 'CREATE_WC_DELINQUENCY_UNDO_RESET'];
console.log('codes missing in Fineract:', [...wc, ...term].filter((c) => !codes.includes(c)), '| old codes present:', absent.filter((c) => codes.includes(c)));
async function user(name, perms) {
  const role = (await ok('POST', '/roles', { name, description: name })).resourceId;
  await ok('PUT', `/roles/${role}/permissions`, { permissions: Object.fromEntries(['ALL_FUNCTIONS_READ', ...perms].map((c) => [c, true])) });
  const password = 'aB7!' + randomBytes(12).toString('hex').replace(/(.)\1+/g, '$1') + 'xY9#';
  await ok('POST', '/users', { username: name, firstname: name, lastname: 'test', email: name + '@example.com', officeId: 1, roles: [role], sendPasswordToEmail: false, password, repeatPassword: password });
  return { name, password, auth: `${name}:${password}` };
}
const users = { workingCapital: await user('wcuser', wc), termLoan: await user('termuser', term) };
const client = (await ok('POST', '/clients', { officeId: 1, legalFormId: 1, firstname: 'Asha', lastname: 'Trader', active: true, activationDate: '2026-01-05', submittedOnDate: '2026-01-05', ...D })).clientId;
const rules = ['DUE_PENALTY', 'DUE_FEE', 'DUE_PRINCIPAL', 'IN_ADVANCE_PENALTY', 'IN_ADVANCE_FEE', 'IN_ADVANCE_PRINCIPAL'];
const product = (await ok('POST', '/working-capital-loan-products', { name: 'Shop advance', shortName: 'SHOP', currencyCode: 'USD', digitsAfterDecimal: 2, inMultiplesOf: 1, amortizationType: 'EIR', npvDayCount: 360, principal: 10000, periodPaymentRate: 18, repaymentEvery: 1, repaymentFrequencyType: 'DAYS', accountingRule: 'NONE', paymentAllocation: [{ transactionType: 'DEFAULT', paymentAllocationOrder: rules.map((r, i) => ({ paymentAllocationRule: r, order: i + 1 })) }], ...D })).resourceId;
const loan = async (day = today) => (await ok('POST', '/working-capital-loans', { clientId: client, productId: product, principalAmount: 5000, periodPaymentRate: 18, totalPaymentVolume: 5000, submittedOnDate: day, expectedDisbursementDate: day, ...D })).resourceId;
const act = (id, c, b) => ok('POST', `/working-capital-loans/${id}?command=${c}`, { ...b, ...D });
const approve = (id) => act(id, 'approve', { approvedOnDate: today, approvedLoanAmount: 5000, expectedDisbursementDate: today });
const pending = await loan();
const approved = await loan(); await approve(approved);
const active = await loan(); await approve(active); await act(active, 'disburse', { actualDisbursementDate: today, transactionAmount: 5000 });
await ok('POST', `/working-capital-loans/${active}/transactions?command=repayment`, { transactionDate: today, transactionAmount: 100, ...D });
const now = new Date().toISOString().slice(0, 10); const uiLoan = await loan(now);
const refused = await call(users.termLoan.auth, 'POST', `/working-capital-loans/${pending}?command=approve`, { approvedOnDate: today, approvedLoanAmount: 5000, expectedDisbursementDate: today, ...D });
console.log('Fineract, term loan user approves a working capital loan:', refused.status);

fs.mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
const apps = { before: 'http://localhost:4200', after: 'http://localhost:4201' };
const result = {};
const Q = '?productType=working-capital';
async function login(base, u) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/api/')) console.log('  http', r.status(), r.url().slice(0, 140)); });
  await page.goto(base + '/#/login');
  await page.locator('input[formcontrolname="username"]').fill(u.name);
  await page.locator('input[formcontrolname="password"]').fill(u.password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL((x) => !x.href.includes('login'), { timeout: 45000 });
  await page.waitForTimeout(1500);
  return page;
}
const root = (id) => `/#/clients/${client}/loans-accounts/${id}`;
const items = async (page) => (await page.locator('.mat-mdc-menu-panel button:visible').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
async function menu(page, base, id, shot) {
  await page.goto(base + root(id) + '/general' + Q);
  const trigger = page.getByRole('button', { name: 'Loan Account Actions' });
  await trigger.waitFor({ timeout: 30000 });
  await page.waitForTimeout(800); await trigger.click(); await page.waitForTimeout(500);
  const main = await items(page);
  const more = page.locator('.mat-mdc-menu-panel button:visible').filter({ hasText: /^\s*More\s*$/ });
  let extra = [];
  if (await more.count()) { await more.click(); await page.waitForTimeout(500); extra = (await items(page)).filter((i) => !main.includes(i)); }
  await page.screenshot({ path: `shots/${shot}.png` });
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  return { main: main.map((m) => m.replace(/^\w+ (?=x)/, '')), more: extra };
}
async function submit(page, base, id, action, shot) {
  await page.goto(base + root(id) + '/actions/' + encodeURIComponent(action) + Q);
  await page.waitForTimeout(2500);
  if (shot) await page.screenshot({ path: `shots/${shot}.png` });
  const at = decodeURIComponent(page.url().split('#')[1]);
  return !at.includes('/actions/') ? 'sent to ' + at : (await page.getByRole('button', { name: 'Submit' }).count()) ? 'Submit shown' : 'no Submit';
}
for (const [app, base] of Object.entries(apps)) for (const [kind, u] of Object.entries(users)) {
  console.log('==', app, kind); const page = await login(base, u); const r = (result[`${app} ${kind}`] = {}); const s = `${app}-${kind}`;
  r.pending = await menu(page, base, pending, s + '-pending');
  r.approved = await menu(page, base, approved, s + '-approved');
  r.active = await menu(page, base, active, s + '-active');
  r.approvePage = await submit(page, base, pending, 'Approve', s + '-approve-page');
  r.rejectPage = await submit(page, base, pending, 'Reject');
  r.disbursePage = await submit(page, base, approved, 'Disburse', s + '-disburse-page');
  r.undoApprovalPage = await submit(page, base, approved, 'Undo Approval');
  r.undoDisbursalPage = await submit(page, base, active, 'Undo Disbursal');
  await page.goto(base + root(active) + '/transactions' + Q); await page.waitForTimeout(2500);
  const rows = page.locator('button.act-btn'); r.transactionMenus = [];
  for (let i = 0; i < (await rows.count()); i++) { await rows.nth(i).click(); await page.waitForTimeout(400); r.transactionMenus.push(await items(page)); if (!i) await page.screenshot({ path: `shots/${s}-transactions.png` }); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  await page.context().close();
}
console.log(JSON.stringify(result, null, 1)); fs.writeFileSync('shots/result.json', JSON.stringify(result, null, 1));
// The whole path with only the working capital permissions, through the new build.
const page = await login(apps.after, users.workingCapital); const state = async () => (await ok('GET', `/working-capital-loans/${uiLoan}`)).status?.value;
console.log('start:', await state());
page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('command=')) console.log('  POST', q.url().split('/v1')[1]); });
for (const a of ['Approve', 'Undo Approval', 'Approve', 'Disburse', 'Undo Disbursal']) {
  console.log(a, '|', await submit(page, apps.after, uiLoan, a));
  const note = page.locator('textarea'); if (await note.count()) await note.first().fill('checked');
  await page.getByRole('button', { name: 'Submit' }).click({ timeout: 10000 }).catch((e) => console.log('  click failed', e.message.slice(0, 700)));
  await page.waitForTimeout(3000); await page.screenshot({ path: `shots/flow-${a.replace(' ', '-')}.png` }); console.log('  status now:', await state());
}
await browser.close();
