const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { auth, invite, session, ttl } = require('../apps/web/dist-server/core/auth.js');

process.env.JWT_SECRET = Buffer.alloc(32, 7).toString('base64');
const now = new Date('2026-12-23T12:00:00Z');
const password = 'Palavra passe sintética';
const email = 'admin@example.test';
const metadata = { now, ip: '127.0.0.1', params: {} };

test('convite configura apenas a palavra-passe e login devolve sessão JWT revogável', async () => {
  const state = emptyState();
  const { code } = invite(state, { email, name: 'Pessoa de teste', role: 'admin' }, null, now);
  const enrolled = await auth(state, 'auth.enroll', { code, password }, metadata);
  assert.equal(enrolled.user.email, email);
  await assert.rejects(auth(state, 'auth.enroll', { code, password }, metadata), { status: 401 });
  const result = await auth(state, 'auth.login', { email, password }, metadata);
  assert.equal(result.cookie.split('.').length, 3);
  assert.equal(result.user.id, enrolled.user.id);
  const claims = JSON.parse(Buffer.from(result.cookie.split('.')[1], 'base64url'));
  assert.equal(claims.sub, result.user.id);
  assert.ok(!JSON.stringify(claims).includes(email));
  assert.equal(session(state, result.cookie, now).id, result.user.id);
  assert.throws(() => session(state, result.cookie, new Date(+now + ttl)), { status: 401 });
  await auth(state, 'auth.logout', {}, { ...metadata, cookie: result.cookie });
  assert.throws(() => session(state, result.cookie, now), { status: 401 });
  await assert.rejects(auth(state, 'auth.login', { email, password: 'incorreta' }, metadata), { status: 401 });
});

test('admin cria conta com senha provisória, utilizador troca e admin redefine senha', async () => {
  const state = emptyState();
  const { code } = invite(state, { email, name: 'Admin de teste', role: 'admin' }, null, now);
  await auth(state, 'auth.enroll', { code, password }, metadata);
  const adminLogin = await auth(state, 'auth.login', { email, password }, metadata);

  const memberEmail = 'membro@example.test';
  const tempPassword = 'Provisoria123';
  const created = await auth(
    state,
    'users.create',
    { name: 'Membro Teste', email: memberEmail, role: 'assistant', password: tempPassword },
    { ...metadata, cookie: adminLogin.cookie },
  );
  assert.equal(created.mustChangePassword, true);
  assert.equal(created.active, true);

  const memberLogin = await auth(state, 'auth.login', { email: memberEmail, password: tempPassword }, metadata);
  assert.equal(memberLogin.user.mustChangePassword, true);

  const newPassword = 'NovaSenhaSegura456';
  const changed = await auth(
    state,
    'auth.password',
    { currentPassword: tempPassword, newPassword },
    { ...metadata, cookie: memberLogin.cookie },
  );
  assert.equal(changed.user.mustChangePassword, false);

  await assert.rejects(auth(state, 'auth.login', { email: memberEmail, password: tempPassword }, metadata), { status: 401 });
  const relogin = await auth(state, 'auth.login', { email: memberEmail, password: newPassword }, metadata);
  assert.equal(relogin.user.mustChangePassword, false);

  const resetPassword = 'ResetProvisoria789';
  const reset = await auth(
    state,
    'users.reset-password',
    { password, temporaryPassword: resetPassword },
    { ...metadata, cookie: adminLogin.cookie, params: { id: created.id } },
  );
  assert.equal(reset.mustChangePassword, true);
  assert.throws(() => session(state, relogin.cookie, now), { status: 401 });
  const afterReset = await auth(state, 'auth.login', { email: memberEmail, password: resetPassword }, metadata);
  assert.equal(afterReset.user.mustChangePassword, true);
});
