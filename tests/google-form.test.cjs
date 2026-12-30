const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { operate } = require('../apps/web/dist-server/core/operations.js');

const office = { id: 'secretary', role: 'secretary' };
const counts = { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 2, mciKids: 11, visitors: 11 };

test('pré-preenche o formulário semanal de Porto com fichas aprovadas e opções válidas', async () => {
  const state = emptyState();
  const date = '2026-12-27';
  state.services.one = { date, counts, status: 'approved' };
  state.services.two = { date, counts, status: 'pending' };
  for (const [index, title] of ['Conectados', 'Evento Brave', 'Evento de Casais', 'Encontro local'].entries()) {
    state.events[index] = { date, title, participants: index + 10, category: 'event', status: 'approved', responsible: 'Nome privado' };
  }
  state.events.impact = { date, category: 'impact', participants: 15, impactAudience: 'adults', status: 'approved' };
  state.events.baptism = { date, category: 'baptism', metrics: { adults: 2, children: 1, youth: 3 }, status: 'approved' };
  state.events.course = { date, category: 'cmc', metrics: { completed: 5 }, status: 'approved' };
  const report = await operate(state, office, 'reports.weekly', { date });
  const url = new URL(report.prefilledForm.href);
  assert.equal(url.pathname.split('/').at(-1), 'viewform');
  assert.equal(url.searchParams.get('usp'), 'pp_url');
  for (const [key, value] of Object.entries({
    1909666846: '2026-12-21', 944020540: date, 156484571: 'Porto', 281204559: '1',
    891039435: '59', 1678145941: '19', 156302831: '2', 212308040: '11', 1649369950: '11',
    340065552: 'Conectados', 1459325439: '10', 1679090673: 'Evento Brave', 139241300: '11',
    1422533928: 'Evento de Casais', 1581342450: '12', 1767945121: 'Encontro local - 13',
    315256826: 'Adultos', 2024397382: '15', 557581597: '2', 936792749: '4', 185173534: '5'
  })) assert.equal(url.searchParams.get('entry.' + key), value);
  assert.ok(!url.href.includes('Nome'));
  assert.equal(state.submissions[report.start], undefined);
  const pastor = await operate(state, { id: 'pastor', role: 'pastor' }, 'reports.weekly', { date });
  assert.equal(pastor.prefilledForm, undefined);
});
test('deixa escolhas indisponíveis para revisão e preserva ligações de outros formulários', async () => {
  const state = emptyState();
  const date = '2026-12-27';
  state.events.impact = { date, category: 'impact', participants: 20, status: 'approved' };
  const report = await operate(state, office, 'reports.weekly', { date });
  const url = new URL(report.prefilledForm.href);
  assert.equal(url.searchParams.get('entry.281204559'), null);
  assert.equal(url.searchParams.get('entry.315256826'), null);
  assert.equal(url.searchParams.get('entry.2024397382'), '20');
  assert.ok(report.prefilledForm.notes.length >= 2);
  state.settings.church = { church: 'MCI Porto', form: 'https://docs.google.com/forms/d/e/other/viewform' };
  assert.equal((await operate(state, office, 'reports.weekly', { date })).prefilledForm, undefined);
});

test('regista escolhas oficiais e eventos livres, com as mesmas respostas na pré-visualização e no formulário', async () => {
  const state = emptyState();
  const assistant = { id: 'mci-assistant', role: 'assistant' };
  const date = '2026-12-27';
  const options = await operate(state, assistant, 'events.options');
  assert.equal(options.formEvents.length, 12);
  assert.ok(options.formEvents.includes('Evento MCI Women'));
  const save = (user, body, verb = 'create', id) => operate(state, user, 'events.' + verb, body, { id });
  const approve = async (input, i) => {
    const draft = await save(assistant, { date, responsible: 'Responsável', key: 'create-' + i, ...input });
    const pending = await save(assistant, { version: draft.version, key: 'submit-' + i }, 'submit', draft.id);
    return save(office, { version: pending.version, key: 'approve-' + i }, 'approve', draft.id);
  };
  await approve({ category: 'event', formEvent: 'Evento MCI Women', participants: 31 }, 101);
  await approve({ category: 'event', formEvent: '', title: 'Evento Brave', participants: 27 }, 102);
  await approve({ category: 'event', formEvent: '', title: 'Encontro local', participants: 18 }, 103);
  await assert.rejects(save(assistant, { date, responsible: 'Responsável', category: 'event',
    formEvent: 'Opção inexistente', participants: 1, key: 'event-invalid' }), { status: 422 });
  const draft = await save(assistant, { date, title: 'Impacto', category: 'impact', participants: 12, responsible: 'Responsável', key: 'impact-draft' });
  await assert.rejects(save(assistant, { version: draft.version, key: 'impact-submit' }, 'submit', draft.id), { status: 422, fields: ['impactAudience'] });
  const weekly = await operate(state, office, 'reports.weekly', { date });
  const answers = new Map(weekly.prefilledForm.answers);
  const url = new URL(weekly.prefilledForm.href);
  assert.equal(answers.get('Evento 1'), 'Evento MCI Women');
  assert.equal(answers.get('Participantes 1'), 31);
  assert.equal(answers.get('Evento 2'), null);
  assert.equal(answers.get('Evento 3'), null);
  assert.equal(answers.get('Outros eventos'), 'Encontro local - 18\nEvento Brave - 27');
  assert.equal(url.searchParams.get('entry.1767945121'), answers.get('Outros eventos'));
  for (const label of ['Impacto', 'Quantos participantes?', 'Adultos batizados', 'Crianças/Adolescentes Batizados:', 'Alunos que concluíram o CMC']) {
    assert.equal(answers.get(label), null);
  }
});

test('os eventos oficiais que excedem os três lugares passam para Outros eventos, um por linha', async () => {
  const state = emptyState();
  const events = [
    ['2026-12-21', 'Conectados', 15],
    ['2026-12-22', 'Evento Brave', 22],
    ['2026-12-23', 'Mega GV', 33],
    ['2026-12-24', 'Evento de Casais', 44],
    ['2026-12-25', 'Oração/Vigília', 55],
  ];
  for (const [date, title, participants] of events) {
    state.events[date] = { date, title, participants, formEvent: title, category: 'event', status: 'approved' };
  }
  state.events.pending = {
    date: '2026-12-26', title: 'Evento de Adoração', participants: 66, category: 'event', status: 'pending',
  };
  const report = await operate(state, office, 'reports.weekly', { date: '2026-12-27' });
  const url = new URL(report.prefilledForm.href);
  const fields = new Map(report.prefilledForm.answers);
  for (const [key, value] of Object.entries({
    340065552: 'Conectados', 1459325439: '15',
    1679090673: 'Evento Brave', 139241300: '22',
    1422533928: 'Mega GV', 1581342450: '33',
    1767945121: 'Evento de Casais - 44\nOração/Vigília - 55',
  })) assert.equal(url.searchParams.get('entry.' + key), value);
  assert.equal(fields.get('Outros eventos'), url.searchParams.get('entry.1767945121'));
});


test('o campo Crianças/Adolescentes Batizados: soma registos novos e históricos sem duplicação', async () => {
  const state = emptyState();
  const date = '2026-12-27';
  state.events.legacy = { date, category: 'baptism', status: 'approved', metrics: { adults: 1, children: 2, youth: 3 } };
  const draft = await operate(state, office, 'events.create', {
    date, category: 'baptism', title: 'Batismo', responsible: 'Responsável', metrics: { adults: 2, minors: 4 }, key: 'baptisms-create',
  });
  const pending = await operate(state, office, 'events.submit', { version: draft.version, key: 'baptisms-submit' }, { id: draft.id });
  await operate(state, office, 'events.approve', { version: pending.version, key: 'baptisms-approve' }, { id: draft.id });

  const week = await operate(state, office, 'reports.weekly', { date });
  assert.equal(new Map(week.prefilledForm.answers).get('Crianças/Adolescentes Batizados:'), 9);
  assert.equal(new URL(week.prefilledForm.href).searchParams.get('entry.936792749'), '9');
  assert.equal(week.baptisms.adults, 3);

  state.events.november = { date: '2026-11-29', category: 'baptism', status: 'approved', metrics: { adults: 0, children: 1, youth: 1 } };
  await operate(state, office, 'months.close', {}, { month: '2026-11' });
  delete state.months['2026-11'].versions[0].report.baptisms.minors;
  assert.equal((await operate(state, office, 'reports.annual', { date })).baptisms.minors, 11);
});
