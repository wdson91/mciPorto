import { database } from '../db/mongo';
import { maintenance } from '../core/notifications';
import { sendNext, transport } from '../core/mailer';
import { dispatchScheduledPushes } from '../core/push';

const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

async function work() {
  const store = database();
  const mailer = transport();
  let active = true;
  process.on('SIGTERM', () => { active = false; });
  process.on('SIGINT', () => { active = false; });
  try {
    while (active) {
      try {
        await store.transaction(state => maintenance(state, new Date()));
        await dispatchScheduledPushes(store, new Date());
        if (mailer) {
          for (let index = 0; index < 25 && active; index++) {
            if (!await sendNext(store, mailer)) break;
          }
        }
      } catch (error: any) {
        console.error('Falha numa tarefa do servidor.', error.code || error.constructor?.name);
      }
      for (let tick = 0; tick < 30 && active; tick++) await wait(1000);
    }
  } finally {
    mailer?.close();
    await store.close();
  }
}

work().catch(() => {
  console.error('Não foi possível iniciar o worker.');
  process.exitCode = 1;
});
