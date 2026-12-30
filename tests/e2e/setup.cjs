const { invite } = require('../../apps/web/dist-server/core/auth.js');
const { database } = require('../../apps/web/dist-server/db/mongo.js');
const { randomUUID } = require('node:crypto');

async function inviteSyntheticUsers() {
  if (process.env.MCI_TEST_DATABASE !== 'isolated') throw new Error('Aponte para uma base de testes isolada.');
  const store = database();
  const stamp = randomUUID().slice(0, 8);
  try {
    return await store.transaction(state => Object.fromEntries(['assistant', 'secretary', 'pastor', 'admin'].map(role => {
      const email = role + '-' + stamp + '@example.test';
      const identity = { email, role, name: 'Teste ' + role };
      return [role, { ...identity, code: invite(state, identity, null, new Date()).code }];
    })));
  } finally { await store.pool.end(); }
}
module.exports = { inviteSyntheticUsers };
