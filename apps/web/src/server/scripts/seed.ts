import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { collections, database, type State } from '../db/mongo';
import { archiveDeadline, lisbonClock, shift } from '../core/domain';
import { formUrl } from '../core/weekly-google-form';
import { getReport } from '../core/sheets';
import { recordSubmission } from '../core/form-submissions';

const passwordOptions = { memoryCost: 65536, timeCost: 3, parallelism: 1 };

function mostRecentSunday(isoDate: string): string {
  const day = new Date(isoDate + 'T00:00:00Z').getUTCDay(); // 0 = Sun
  return shift(isoDate, -day);
}

function birthWithYear(mmddDate: string, year: number): string {
  const suffix = mmddDate.slice(4);
  if (suffix === '-02-29' && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1) return `${year}-02-28`;
  return `${year}${suffix}`;
}

async function seed() {
  const force = process.argv.includes('--force');
  const allowRemote = process.argv.includes('--allow-remote');
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mci_porto?directConnection=true';

  if (uri.startsWith('mongodb+srv://') && !allowRemote) {
    throw new Error('Recusado: MONGODB_URI aponta para um cluster remoto (mongodb+srv://). Use o MongoDB local ou passe --allow-remote.');
  }

  const store = database(uri);
  try {
    const existingUsers = await store.read(state => Object.keys(state.users).length, ['users']);
    if (existingUsers > 0 && !force) {
      console.log(`Base de dados já contém ${existingUsers} utilizador(es). Use --force para repor os dados de teste.`);
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const today = lisbonClock(now).date;
    const lastSun = mostRecentSunday(today);

    const [defaultHash, tempHash] = await Promise.all([
      hash('MciPorto2026!', passwordOptions),
      hash('Provisoria123', passwordOptions),
    ]);

    await store.transaction(async (state: State) => {
      if (force) {
        for (const col of collections) {
          state[col] = Object.create(null);
        }
      }

      // 1) Users (5 accounts covering all roles + 1 forced password change)
      const admin = {
        id: 'seed-admin',
        name: 'Carlos Mendes',
        email: 'admin@mciporto.test',
        role: 'admin',
        active: true,
        recoveryPending: false,
        mustChangePassword: false,
        password: defaultHash,
        createdAt: nowIso,
        authUpdatedAt: nowIso,
      };
      const secretary = {
        id: 'seed-secretary',
        name: 'Beatriz Oliveira',
        email: 'secretaria@mciporto.test',
        role: 'secretary',
        active: true,
        recoveryPending: false,
        mustChangePassword: false,
        password: defaultHash,
        createdAt: nowIso,
        authUpdatedAt: nowIso,
      };
      const pastor = {
        id: 'seed-pastor',
        name: 'Pr. João Silva',
        email: 'pastor@mciporto.test',
        role: 'pastor',
        active: true,
        recoveryPending: false,
        mustChangePassword: false,
        password: defaultHash,
        createdAt: nowIso,
        authUpdatedAt: nowIso,
      };
      const assistant = {
        id: 'seed-assistant',
        name: 'Tiago Ferreira',
        email: 'assistente@mciporto.test',
        role: 'assistant',
        active: true,
        recoveryPending: false,
        mustChangePassword: false,
        password: defaultHash,
        createdAt: nowIso,
        authUpdatedAt: nowIso,
      };
      const pendingPassUser = {
        id: 'seed-new',
        name: 'Sofia Costa',
        email: 'novo@mciporto.test',
        role: 'assistant',
        active: true,
        recoveryPending: false,
        mustChangePassword: true,
        password: tempHash,
        createdAt: nowIso,
        authUpdatedAt: nowIso,
      };
      for (const u of [admin, secretary, pastor, assistant, pendingPassUser]) {
        state.users[u.id] = u;
      }

      // 2) Settings
      state.settings.church = {
        church: 'MCI Porto',
        form: formUrl,
        formVerified: true,
        pastorPhone: '+351910000001',
        noticeVersion: '1',
        notice: 'O contacto é facultativo. Pode retirar a autorização junto da secretaria.',
      };
      state.settings.emailAlerts = {
        items: [
          {
            id: 'alert-pastor',
            label: 'Pastor',
            email: 'pastor@mciporto.test',
            enabled: true,
            topics: ['birthdays', 'people'],
            time: '09:00',
          },
          {
            id: 'alert-secretary',
            label: 'Secretaria',
            email: 'secretaria@mciporto.test',
            enabled: true,
            topics: ['birthdays', 'forms'],
            time: '09:00',
          },
        ],
        updatedAt: nowIso,
      };

      // 3) Contacts (16 active + 2 archived = 18 people)
      const peopleData: Array<{
        id: string;
        name: string;
        phone: string;
        email: string;
        birth: string;
        welcomed: string;
        notes: string;
        status?: 'active' | 'archived';
      }> = [
        { id: 'c01', name: 'Ana Rita Sousa', phone: '+351911000001', email: 'ana.sousa@example.test', birth: birthWithYear(today, 1991), welcomed: shift(today, -180), notes: 'Aniversário hoje. Equipa de boas-vindas.' },
        { id: 'c02', name: 'Miguel Santos', phone: '+351911000002', email: 'miguel.santos@example.test', birth: birthWithYear(today, 1986), welcomed: shift(today, -365), notes: 'Aniversário hoje. Voluntário de som.' },
        { id: 'c03', name: 'Mariana Ribeiro', phone: '+351911000003', email: 'mariana.ribeiro@example.test', birth: birthWithYear(shift(today, 1), 1994), welcomed: shift(today, -240), notes: 'Participa no grupo de jovens.' },
        { id: 'c04', name: 'Pedro Almeida', phone: '+351911000004', email: 'pedro.almeida@example.test', birth: birthWithYear(shift(today, 2), 1982), welcomed: shift(today, -400), notes: 'Casado com Ana Rita Sousa.' },
        { id: 'c05', name: 'Inês Carvalho', phone: '+351911000005', email: 'ines.carvalho@example.test', birth: birthWithYear(shift(today, 6), 1997), welcomed: shift(today, -90), notes: 'MCI Kids.' },
        { id: 'c06', name: 'Diogo Martins', phone: '+351911000006', email: 'diogo.martins@example.test', birth: birthWithYear(shift(today, -5), 1989), welcomed: shift(today, -120), notes: '' },
        { id: 'c07', name: 'Helena Rocha', phone: '+351911000007', email: 'helena.rocha@example.test', birth: birthWithYear(shift(today, -10), 1978), welcomed: shift(today, -500), notes: 'Líder de intercessão.' },
        { id: 'c08', name: 'Rui Pereira', phone: '+351911000008', email: 'rui.pereira@example.test', birth: birthWithYear(shift(today, 12), 1980), welcomed: shift(today, -300), notes: '' },
        { id: 'c09', name: 'Catarina Lopes', phone: '+351911000009', email: 'catarina.lopes@example.test', birth: birthWithYear(shift(today, -3), 1995), welcomed: shift(today, -70), notes: 'Concluiu CMC.' },
        { id: 'c10', name: 'Bruno Teixeira', phone: '+351911000010', email: 'bruno.teixeira@example.test', birth: birthWithYear(shift(today, 18), 1992), welcomed: shift(today, -210), notes: 'Equipa de multimédia.' },
        { id: 'c11', name: 'Sara Monteiro', phone: '+351911000011', email: 'sara.monteiro@example.test', birth: birthWithYear(shift(today, 45), 1988), welcomed: shift(today, -340), notes: '' },
        { id: 'c12', name: 'André Gonçalves', phone: '+351911000012', email: 'andre.goncalves@example.test', birth: birthWithYear(shift(today, 75), 1984), welcomed: shift(today, -600), notes: 'Líder de grupo familiar.' },
        { id: 'c13', name: 'Laura Ferreira', phone: '+351911000013', email: 'laura.ferreira@example.test', birth: birthWithYear(shift(today, 110), 2001), welcomed: shift(today, -40), notes: 'Nova visitante acolhida.' },
        { id: 'c14', name: 'Nuno Dias', phone: '+351911000014', email: 'nuno.dias@example.test', birth: birthWithYear(shift(today, 140), 1975), welcomed: shift(today, -450), notes: '' },
        { id: 'c15', name: 'Patrícia Correia', phone: '+351911000015', email: 'patricia.correia@example.test', birth: birthWithYear(shift(today, 200), 1990), welcomed: shift(today, -150), notes: 'Apoio administrativo.' },
        { id: 'c16', name: 'Filipe Nunes', phone: '+351911000016', email: 'filipe.nunes@example.test', birth: birthWithYear(shift(today, 240), 1999), welcomed: shift(today, -60), notes: '' },
        { id: 'c17', name: 'Ricardo Azevedo', phone: '+351911000017', email: 'ricardo.azevedo@example.test', birth: birthWithYear(shift(today, 30), 1983), welcomed: shift(today, -700), notes: 'Mudou de cidade.', status: 'archived' },
        { id: 'c18', name: 'Vânia Pinto', phone: '+351911000018', email: 'vania.pinto@example.test', birth: birthWithYear(shift(today, 60), 1993), welcomed: shift(today, -550), notes: 'Pedido de arquivo.', status: 'archived' },
      ];

      for (const p of peopleData) {
        const archived = p.status === 'archived';
        const archivedOn = archived ? shift(today, -30) : null;
        state.contacts[p.id] = {
          id: p.id,
          name: p.name,
          phone: p.phone,
          email: p.email,
          birth: p.birth,
          welcomed: p.welcomed,
          notes: p.notes,
          status: archived ? 'archived' : 'active',
          version: 1,
          createdAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
          ...(archivedOn ? { archivedOn, deleteOn: archiveDeadline(archivedOn) } : {}),
          permission: { purpose: 'welcome_contact', basis: 'consent', allowed: true, notice: '1', at: nowIso },
        };
      }

      // 4) Relationships (including 1 wedding anniversary TODAY!)
      const rels = [
        { id: 'rel1', from: 'c01', to: 'c04', type: 'spouse', wedding: birthWithYear(today, 2019) },
        { id: 'rel2', from: 'c07', to: 'c08', type: 'spouse', wedding: birthWithYear(shift(today, 14), 2005) },
        { id: 'rel3', from: 'c07', to: 'c03', type: 'parent', wedding: '' },
        { id: 'rel4', from: 'c02', to: 'c10', type: 'friend', wedding: '' },
        { id: 'rel5', from: 'c05', to: 'c13', type: 'family', wedding: '' },
      ];
      for (const r of rels) {
        state.relationships[r.id] = { ...r, createdAt: new Date(now.getTime() - 10 * 86400000).toISOString() };
      }

      // 5) Pending Welcomes (3)
      const welcomeList = [
        { id: 'w1', name: 'Daniela Marques', phone: '+351912100001', hoursAgo: 4 },
        { id: 'w2', name: 'Gustavo Ramos', phone: '+351912100002', hoursAgo: 26 },
        { id: 'w3', name: 'Beatriz Fonseca', phone: '+351912100003', hoursAgo: 50 },
      ];
      for (const w of welcomeList) {
        state.welcomes[w.id] = {
          id: w.id,
          name: w.name,
          phone: w.phone,
          status: 'pending',
          notice: '1',
          at: new Date(now.getTime() - w.hoursAgo * 3600000).toISOString(),
        };
      }

      // 6) Sunday Services (6 approved + 1 pending + 1 returned)
      const serviceConfigs = [
        { id: 'srv-0', weeksAgo: 0, order: 1, status: 'approved', counts: { adults: 78, includedVolunteers: 16, roomVolunteers: 4, auditoriumKids: 12, mciKids: 15, visitors: 9 } },
        { id: 'srv-1', weeksAgo: 1, order: 1, status: 'approved', counts: { adults: 72, includedVolunteers: 15, roomVolunteers: 3, auditoriumKids: 10, mciKids: 14, visitors: 7 } },
        { id: 'srv-2', weeksAgo: 2, order: 1, status: 'approved', counts: { adults: 80, includedVolunteers: 18, roomVolunteers: 4, auditoriumKids: 13, mciKids: 16, visitors: 11 } },
        { id: 'srv-3', weeksAgo: 3, order: 1, status: 'approved', counts: { adults: 68, includedVolunteers: 14, roomVolunteers: 3, auditoriumKids: 9, mciKids: 12, visitors: 5 } },
        { id: 'srv-4', weeksAgo: 4, order: 1, status: 'approved', counts: { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 11, mciKids: 13, visitors: 8 } },
        { id: 'srv-5', weeksAgo: 5, order: 1, status: 'approved', counts: { adults: 70, includedVolunteers: 15, roomVolunteers: 2, auditoriumKids: 8, mciKids: 11, visitors: 6 } },
        { id: 'srv-6', weeksAgo: 0, order: 2, status: 'pending', counts: { adults: 42, includedVolunteers: 8, roomVolunteers: 2, auditoriumKids: 4, mciKids: 6, visitors: 5 } },
        { id: 'srv-7', weeksAgo: 1, order: 2, status: 'returned', returnReason: 'Confirmar o número de crianças no MCI Kids.', counts: { adults: 38, includedVolunteers: 7, roomVolunteers: 2, auditoriumKids: 5, mciKids: 0, visitors: 3 } },
      ];
      for (const s of serviceConfigs) {
        const day = shift(lastSun, -7 * s.weeksAgo);
        state.services[s.id] = {
          id: s.id,
          date: day,
          order: s.order,
          counts: s.counts,
          status: s.status,
          version: 1,
          author: assistant.id,
          ...(s.status === 'approved' ? { reviewer: secretary.id, reviewedAt: nowIso } : {}),
          ...(s.returnReason ? { returnReason: s.returnReason, reviewer: secretary.id, reviewedAt: nowIso } : {}),
          updatedAt: nowIso,
        };
      }

      // 7) Events (5 approved + 1 pending)
      const eventConfigs = [
        { id: 'evt-1', date: shift(lastSun, -1), category: 'event', formEvent: 'Evento Brave', title: 'Evento Brave', responsible: 'Tiago Ferreira', participants: 42, status: 'approved', observations: 'Ótima participação dos jovens.' },
        { id: 'evt-2', date: shift(lastSun, -8), category: 'event', formEvent: 'Evento MCI Women', title: 'Evento MCI Women', responsible: 'Beatriz Oliveira', participants: 56, status: 'approved', observations: '' },
        { id: 'evt-3', date: shift(lastSun, -2), category: 'impact', title: 'Impacto', responsible: 'André Gonçalves', participants: 28, impactAudience: 'youth', status: 'approved', observations: 'Ação social no centro do Porto.' },
        { id: 'evt-4', date: lastSun, category: 'baptism', title: 'Batismo', responsible: 'Pr. João Silva', participants: 0, metrics: { adults: 4, minors: 2 }, status: 'approved', observations: 'Celebração de batismos.' },
        { id: 'evt-5', date: shift(lastSun, -15), category: 'cmc', title: 'CMC', responsible: 'Catarina Lopes', participants: 0, metrics: { completed: 9 }, status: 'approved', observations: 'Turma concluída.' },
        { id: 'evt-6', date: shift(lastSun, -3), category: 'event', formEvent: 'Oração/Vigília', title: 'Oração/Vigília', responsible: 'Helena Rocha', participants: 31, status: 'pending', observations: 'Aguarda validação da secretaria.' },
        { id: 'evt-draft', date: today, category: 'event', formEvent: '', title: 'Encontro de líderes (rascunho)', responsible: 'Tiago Ferreira', participants: 14, status: 'draft', observations: 'Rascunho para testar eliminação.' },
      ];
      for (const e of eventConfigs) {
        state.events[e.id] = {
          ...e,
          version: 1,
          author: assistant.id,
          ...(e.status === 'approved' ? { reviewer: secretary.id, reviewedAt: nowIso } : {}),
          updatedAt: nowIso,
        };
      }

      // 8) One historical weekly submission (2 weeks ago) — leaves current/last week unsubmitted so popup triggers!
      const twoWeeksAgoSun = shift(lastSun, -14);
      const oldReport = getReport(state, 'weekly', twoWeeksAgoSun);
      recordSubmission(state, secretary, oldReport, { date: twoWeeksAgoSun, confirm: true, key: 'seed-send-01' }, new Date(now.getTime() - 13 * 86400000));

      // 9) Notification rules (1 weekly + 1 daily)
      state.rules['rule-daily'] = {
        id: 'rule-daily',
        enabled: true,
        type: 'both',
        frequency: 'daily',
        time: '09:00',
        days: 0,
        recipients: [admin.id, secretary.id, pastor.id],
        channels: ['inApp'],
      };
      state.rules['rule-weekly'] = {
        id: 'rule-weekly',
        enabled: true,
        type: 'both',
        frequency: 'weekly',
        time: '09:00',
        days: 0,
        recipients: [admin.id, secretary.id, pastor.id],
        channels: ['inApp'],
      };

      // 10) Unread in-app notifications (deliveries)
      for (const recipientId of [admin.id, secretary.id, pastor.id]) {
        const d1 = `${recipientId}:inApp:daily:${today}:c01`;
        state.deliveries[d1] = {
          id: d1,
          recipient: recipientId,
          channel: 'inApp',
          occurrence: `daily:${today}:c01`,
          due: today,
          contactIds: ['c01'],
          kind: 'birth',
          at: nowIso,
          ruleIds: ['rule-daily'],
          status: 'available',
          attempts: 0,
        };
        const d2 = `${recipientId}:inApp:daily:${today}:rel1`;
        state.deliveries[d2] = {
          id: d2,
          recipient: recipientId,
          channel: 'inApp',
          occurrence: `daily:${today}:rel1`,
          due: today,
          contactIds: ['c01', 'c04'],
          kind: 'wedding',
          at: new Date(now.getTime() - 60000).toISOString(),
          ruleIds: ['rule-daily'],
          status: 'available',
          attempts: 0,
        };
      }

      // 11) Audit entry & scheduler marker
      const auditId = randomUUID();
      state.audit[auditId] = {
        id: auditId,
        actor: admin.id,
        action: 'seed.initialized',
        resourceId: null,
        at: nowIso,
        reason: 'Dados de teste locais',
      };
      state.tasks.scheduler = { date: today };
    });

    console.log('Seed concluído com sucesso!');
    console.log('Contas de teste:');
    console.log('  admin@mciporto.test      / MciPorto2026!   (Administrador)');
    console.log('  secretaria@mciporto.test / MciPorto2026!   (Secretaria)');
    console.log('  pastor@mciporto.test     / MciPorto2026!   (Pastor)');
    console.log('  assistente@mciporto.test / MciPorto2026!   (Assistente)');
    console.log('  novo@mciporto.test       / Provisoria123   (Assistente - troca de senha obrigatória)');
    console.log('Dados: 18 contactos (16 ativos, 2 arquivados), 3 acolhimentos, 8 cultos, 6 eventos, lembretes de hoje ativos.');
  } finally {
    await store.close();
  }
}

seed().catch(error => {
  console.error('Erro no seed:', error.message);
  process.exitCode = 1;
});
