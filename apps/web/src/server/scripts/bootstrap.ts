import { database } from '../db/mongo';
import { invite, acceptInvitation } from '../core/auth';

async function bootstrap() {
  const fromInput = process.argv.includes('--password-stdin');
  const [email, ...name] = process.argv.slice(2).filter(value => value !== '--password-stdin');
  let password = '';
  if (fromInput) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    password = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
  }
  if (!email || !name.length) throw new Error('Uso: pnpm bootstrap EMAIL NOME');
  const store = database();
  try {
    const result: any = await store.transaction(async state => {
      if (Object.values(state.users).some(user => user.role === 'admin')) throw new Error('Já existe um administrador.');
      const now = new Date();
      const invitation = invite(state, { email, name: name.join(' '), role: 'admin' }, null, now);
      if (!fromInput) return invitation;
      return acceptInvitation(state, { code: invitation.code, password }, now);
    });
    if (fromInput) console.log('Conta de administrador criada para ' + result.email);
    else console.log('Código de convite para entregar por canal privado: ' + result.code);
  } finally {
    await store.close();
  }
}

bootstrap().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
