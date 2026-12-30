const { test, expect } = require('@playwright/test');
const { inviteSyntheticUsers } = require('./setup.cjs');
const password = 'Palavra de teste 123456';
const origin = 'http://localhost:4000/v1';
const headers = { origin: 'http://localhost:3000', 'x-mci-request': '1' };

async function enroll(context, code) {
  const setup = await context.request.post(origin + '/auth/enroll', { headers, data: { code, password } });
  expect(setup.status()).toBe(200);
  expect((await setup.json()).user.active).toBe(true);
  const cookie = (await context.cookies()).find(item => item.name === 'mci_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.value.split('.')).toHaveLength(3);
}
test('ficha móvel de 102 presenças vai da entrada ao relatório, com quatro perfis', async ({ browser }) => {
  const accounts = await inviteSyntheticUsers();
  const assistant = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true, locale: 'pt-PT', timezoneId: 'Europe/Lisbon' });
  const secretary = await browser.newContext();
  const pastor = await browser.newContext();
  const admin = await browser.newContext();
  try {
    const mobile = await assistant.newPage();
    await mobile.goto('http://localhost:3000');
    await expect(mobile.getByRole('heading', { name: 'Iniciar sessão' })).toBeVisible();
    await mobile.getByRole('button', { name: 'Tenho um convite' }).click();
    await mobile.getByLabel('Código de convite').fill(accounts.assistant.code);
    await mobile.getByLabel('Palavra-passe').fill(password);
    await mobile.getByRole('button', { name: 'Guardar e entrar' }).click();
    await expect(mobile.getByRole('heading', { name: 'Registos de domingo' })).toBeVisible();
    await mobile.getByRole('button', { name: 'Terminar sessão', exact: true }).click();
    await mobile.getByLabel('E-mail').fill(accounts.assistant.email);
    await mobile.getByLabel('Palavra-passe').fill(password);
    await mobile.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(mobile.getByRole('heading', { name: 'Registos de domingo' })).toBeVisible();
    const writes = [];
    mobile.on('request', request => { if (!['GET','OPTIONS'].includes(request.method())) writes.push(request.url()); });
    await mobile.getByRole('button', { name: 'Registar culto' }).click();
    const year = 2100 + Math.floor(Math.random() * 4000);
    const sunday = new Date(Date.UTC(year, 5, 1));
    sunday.setUTCDate(1 + (7 - sunday.getUTCDay()) % 7);
    const day = sunday.toISOString().slice(0, 10);
    await mobile.getByLabel('Data', { exact: true }).fill(day.split('-').reverse().join('/'));
    for (const [label, value] of Object.entries({
      'Adultos no auditório': 75, 'Voluntários incluídos nos adultos': 16, 'Voluntários nas salas': 3,
      'Crianças no auditório': 13, 'Crianças no MCI Kids': 0, 'Visitantes': 11,
    })) await mobile.getByLabel(label, { exact: true }).fill(String(value));
    await expect(mobile.getByTestId('attendance-total')).toHaveText('102');
    if (process.env.MCI_SCREENSHOT) await mobile.screenshot({ path: process.env.MCI_SCREENSHOT });
    await mobile.getByRole('button', { name: 'Enviar para validação' }).click();
    await expect(mobile.getByText('Ficha enviada para validação.')).toBeVisible();
    expect(writes.every(url => url.startsWith(origin + '/'))).toBeTruthy();
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const listed = await assistant.request.get(origin + '/services');
    const [sheet] = await listed.json();
    const blocked = await assistant.request.post(origin + '/services/' + sheet.id + '/approve', { headers, data: { key: 'denied-approval', version: sheet.version } });
    expect(blocked.status()).toBe(403);
    expect((await assistant.request.post(origin + '/exports', { headers, data: { kind: 'contacts', confirm: true } })).status()).toBe(403);
    await mobile.getByRole('button', { name: 'Fechar', exact: true }).click();
    await mobile.getByRole('button', { name: 'Menu', exact: true }).click();
    await mobile.getByRole('button', { name: 'Eventos', exact: true }).click();
    await mobile.getByRole('button', { name: 'Registar evento', exact: true }).click();
    await mobile.getByLabel('Data', { exact: true }).fill(day.split('-').reverse().join('/'));
    await mobile.getByLabel('Evento no formulário da sede').selectOption('Evento Brave');
    await mobile.getByLabel('Responsável', { exact: true }).fill('Responsável de teste');
    await mobile.getByLabel('Participantes', { exact: true }).fill('30');
    await mobile.getByRole('button', { name: 'Enviar para validação' }).click();
    await expect(mobile.getByText('Ficha enviada para validação.')).toBeVisible();
    const [brave] = await (await assistant.request.get(origin + '/events')).json();
    expect(brave.formEvent).toBe('Evento Brave');
    await mobile.getByRole('button', { name: 'Fechar', exact: true }).click();
    await mobile.getByRole('button', { name: 'Registar evento', exact: true }).click();
    await mobile.getByLabel('Data', { exact: true }).fill(day.split('-').reverse().join('/'));
    await mobile.getByLabel('Categoria').selectOption('baptism');
    await mobile.getByLabel('Responsável', { exact: true }).fill('Responsável de teste');
    await mobile.getByLabel('Adultos batizados', { exact: true }).fill('2');
    await mobile.getByLabel('Crianças/Adolescentes Batizados:', { exact: true }).fill('4');
    await mobile.getByRole('button', { name: 'Enviar para validação' }).click();
    await expect(mobile.getByText('Ficha enviada para validação.')).toBeVisible();
    const baptism = (await (await assistant.request.get(origin + '/events')).json()).find(event => event.category === 'baptism');
    expect(baptism.metrics.minors).toBe(4);
    await enroll(secretary, accounts.secretary.code);
    await enroll(pastor, accounts.pastor.code);
    await enroll(admin, accounts.admin.code);
    const approvedEvent = await secretary.request.post(origin + '/events/' + brave.id + '/approve', {
      headers, data: { key: 'approve-event-brave', version: brave.version },
    });
    expect(approvedEvent.status()).toBe(200);
    const approvedBaptism = await secretary.request.post(origin + '/events/' + baptism.id + '/approve', {
      headers, data: { key: 'approve-baptism-minors', version: baptism.version },
    });
    expect(approvedBaptism.status()).toBe(200);
    const desktop = await secretary.newPage();
    await desktop.goto('http://localhost:3000');
    await expect(desktop.getByRole('heading', { name: 'Painel da igreja' })).toBeVisible();
    const before = await pastor.request.get(origin + '/reports/weekly?date=' + day);
    expect((await before.json()).attendance).toBe(0);
    await desktop.getByRole('button', { name: 'Cultos', exact: true }).click();
    await desktop.getByRole('button', { name: 'Culto 1 ' + day.split('-').reverse().join('/') + ' Pendente', exact: true }).click();
    await desktop.getByRole('button', { name: 'Aprovar ficha' }).click();
    await expect(desktop.getByText('Ficha aprovada.')).toBeVisible();
    const after = await pastor.request.get(origin + '/reports/weekly?date=' + day);
    expect((await after.json()).attendance).toBe(102);
    await desktop.getByRole('button', { name: 'Fechar', exact: true }).click();
    await desktop.getByRole('button', { name: 'Relatórios', exact: true }).click();
    await desktop.getByLabel('Data na semana').fill(day.split('-').reverse().join('/'));
    const formLink = desktop.getByRole('link', { name: 'Abrir formulário preenchido' });
    await expect(formLink).toHaveAttribute('href', new RegExp('entry\\.944020540=' + day));
    const formHref = new URL(await formLink.getAttribute('href'));
    expect(formHref.searchParams.get('entry.891039435')).toBe('59');
    expect(formHref.searchParams.get('entry.1649369950')).toBe('11');
    expect(formHref.searchParams.get('entry.340065552')).toBe('Evento Brave');
    expect(formHref.searchParams.get('entry.1459325439')).toBe('30');
    expect(formHref.searchParams.get('entry.936792749')).toBe('4');
    await expect(desktop.getByText('Crianças/Adolescentes Batizados:', { exact: true })).toBeVisible();
    await expect(desktop.getByText('Evento Brave', { exact: true })).toBeVisible();
    await desktop.getByRole('button', { name: 'Enviei', exact: true }).click();
    let confirmation = desktop.getByRole('dialog', { name: 'Confirmar envio do formulário' });
    await confirmation.getByRole('button', { name: 'Ajustar respostas' }).click();
    await confirmation.getByLabel('Visitantes', { exact: true }).fill('12');
    await confirmation.getByRole('button', { name: 'Confirmar que enviei' }).click();
    await desktop.getByRole('button', { name: /Envio 1.*Ver respostas/ }).click();
    const recorded = desktop.getByRole('dialog', { name: 'Respostas do envio 1' });
    await expect(recorded.locator('dd').getByText('12', { exact: true })).toBeVisible();
    await recorded.getByRole('button', { name: 'Fechar' }).click();
    await desktop.getByRole('button', { name: 'Enviei', exact: true }).click();
    confirmation = desktop.getByRole('dialog', { name: 'Confirmar envio do formulário' });
    await confirmation.getByRole('button', { name: 'Confirmar que enviei' }).click();
    await expect(desktop.getByRole('button', { name: /Envio 2.*Ver respostas/ })).toBeVisible();
    await expect(desktop.getByRole('button', { name: /Envio 1.*Ver respostas/ })).toBeVisible();
    expect((await pastor.request.post(origin + '/contacts', { headers, data: { name: 'Teste', phone: '912345678' } })).status()).toBe(403);
    expect((await secretary.request.post(origin + '/contacts', { data: { name: 'Teste', phone: '912345678' } })).status()).toBe(403);
    const file = await secretary.request.post(origin + '/exports', { headers, data: { kind: 'monthly', date: day, format: 'pdf', confirm: true } });
    expect(file.ok()).toBeTruthy();
    expect((await file.body()).subarray(0, 4).toString()).toBe('%PDF');
    const [assistantAccount] = (await (await admin.request.get(origin + '/users')).json()).filter(item => item.email === accounts.assistant.email);
    expect((await admin.request.patch(origin + '/users/' + assistantAccount.id, { headers, data: { active: false } })).ok()).toBeTruthy();
    expect((await assistant.request.get(origin + '/me')).status()).toBe(401);
  } finally {
    await Promise.all([assistant.close(), secretary.close(), pastor.close(), admin.close()]);
  }
});

test('o administrador envia e confirma um XLSX sintético sem duplicar o lote', async ({ browser }) => {
  const Excel = require('../../apps/web/node_modules/exceljs');
  const accounts = await inviteSyntheticUsers();
  const context = await browser.newContext();
  try {
    await enroll(context, accounts.admin.code);
    const book = new Excel.Workbook();
    const sheet = book.addWorksheet('PLANO ANUAL');
    const year = 6100 + Math.floor(Math.random() * 3000);
    const sunday = new Date(Date.UTC(year, 0, 1));
    sunday.setUTCDate(1 + (7 - sunday.getUTCDay()) % 7);
    for (const [cell, value] of Object.entries({
      B3: 'ANO ' + year, B7: 'MÊS', D7: 'DOMINGO', G7: 'ADULTOS AUDITÓRIO',
      B8: 'JANEIRO', C8: '1ª', D8: sunday.getUTCDate(), G8: 8, N8: 2, O8: 'Visitante sintético', R8: 10,
    })) sheet.getCell(cell).value = value;
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    const upload = () => context.request.post(origin + '/imports', {
      headers, multipart: { kind: 'services', file: { name: 'sintetico.xlsx', buffer, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } },
    });
    const first = await upload();
    expect(first.status()).toBe(202);
    const preview = await first.json();
    expect(preview.total).toBe(1);
    expect(JSON.stringify(preview)).not.toContain('Visitante sintético');
    const confirmed = await context.request.post(origin + '/imports/' + preview.id + '/commit', { headers, data: { review: true } });
    expect(confirmed.status()).toBe(200);
    expect((await confirmed.json()).status).toBe('committed');
    expect((await (await upload()).json()).id).toBe(preview.id);
    const date = sunday.toISOString().slice(0, 10);
    const report = await context.request.get(origin + '/reports/weekly?date=' + date);
    expect((await report.json()).attendance).toBe(0);
  } finally { await context.close(); }
});
