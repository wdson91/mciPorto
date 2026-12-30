import { database } from '../db/mongo';
import { recoveryInvite } from '../core/auth';
import { email } from '../core/domain';

async function recover() {
  const address = email(process.argv[2]);
  const store = database();
  try {
    const result = await store.transaction(state => {
      const user = Object.values(state.users).find(item => item.email === address && item.role === 'admin' && item.active);
      if (!user) throw new Error('Administrador ativo não encontrado.');
      return recoveryInvite(state, user, null, new Date());
    });
    console.log('Código de recuperação para entregar por canal privado: ' + result.code);
  } finally {
    await store.close();
  }
}

recover().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
