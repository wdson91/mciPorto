import { database } from '../../../../src/server/db/mongo';
import { maintenance } from '../../../../src/server/core/notifications';
import { sendNext, transport } from '../../../../src/server/core/mailer';
import { dispatchScheduledPushes } from '../../../../src/server/core/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function runCron(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization');
  if (!secret || auth !== `Bearer ${secret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const store = database();
  await store.transaction(state => maintenance(state, new Date()));
  const mailer = transport();
  let sent = 0;
  if (mailer) {
    try {
      for (let i = 0; i < 25; i++) {
        if (!await sendNext(store, mailer)) break;
        sent++;
      }
    } finally {
      mailer.close();
    }
  }
  let pushes = 0;
  try {
    pushes = await dispatchScheduledPushes(store, new Date());
  } catch (error: any) {
    console.error('Falha ao despachar notificações push.', error?.message || error?.code);
  }
  return Response.json({ ok: true, sent, pushes });
}

export const GET = runCron;
export const POST = runCron;
