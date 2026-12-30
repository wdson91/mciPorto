import { normalizedName, minorBaptisms } from './domain';

export const formUrl = 'https://docs.google.com/forms/d/e/1FAIpQLSeEABqGyr1HZRUCayXu_Ps19cnINj0K8L3Z7cWFoLhvkd7AYg/viewform';
const churches = ['Sintra', 'Lisboa', 'Torres Vedras', 'Pêro Pinheiro', 'Setúbal', 'Corroios', 'Santarém', 'Estremoz', 'Caxias', 'Leiria', 'Mafra', 'Porto'];
export const eventChoices = [
  'Conectados', 'Evento Brave', 'Evento MCI Women', 'Mega GV', 'Evento GS Jovens e Adolescentes',
  'Evento GS Adolescentes', 'Evento GS Jovens', 'Evento de Crianças', 'Evento de Casais',
  'SBN - Empresários', 'Oração/Vigília', 'Evento de Adoração',
];
const eventFields: Array<[number, number]> = [[340065552, 1459325439], [1679090673, 139241300], [1422533928, 1581342450]];
export const impactLabels: Record<string, string> = { adults: 'Adultos', youth: 'Adolescentes', children: 'Crianças' };
const civil = (value: string) => value.split('-').reverse().join('/');
const yesCount = (value: number) => value > 0 ? value : null;

export function prefillWeeklyForm(report: any) {
  if (report.form !== formUrl) return undefined;
  const url = new URL(formUrl);
  url.searchParams.set('usp', 'pp_url');
  const notes: string[] = [];
  const answers: Array<[string, string | number | null]> = [];
  const numericFields: number[] = [];
  const add = (label: string, id: number, value: string | number | null, display: string | number | null = value) => {
    answers.push([label, display]);
    if (value !== null) url.searchParams.set('entry.' + id, String(value));
  };
  const addNumber = (label: string, id: number, value: number | null) => {
    numericFields.push(answers.length);
    add(label, id, value);
  };
  add('Segunda-feira', 1909666846, report.start, civil(report.start));
  add('Domingo', 944020540, report.end, civil(report.end));
  const localChurch = normalizedName(report.church).replace(/^mci\s+/, '');
  const church = churches.find(name => normalizedName(name) === localChurch) ?? null;
  add('MCI Local', 156484571, church);
  if (!church) notes.push('Selecione a igreja local no formulário.');
  const sunday = report.sundayServices >= 1 && report.sundayServices <= 4 ? report.sundayServices : null;
  addNumber('Cultos de domingo', 281204559, sunday);
  if (sunday === null) notes.push('O formulário só disponibiliza de 1 a 4 cultos de domingo. Reveja esse campo.');
  addNumber('Adultos sem voluntários', 891039435, report.adults);
  addNumber('Voluntários', 1678145941, report.volunteers);
  addNumber('Crianças no auditório', 156302831, report.auditoriumKids);
  addNumber('Crianças MCI Kids', 212308040, report.mciKids);
  addNumber('Visitantes', 1649369950, report.visitors);

  const events: Array<{ choice: string; participants: number }> = [];
  const others: string[] = [];
  for (const event of report.events) {
    const choice = event.formEvent ?? eventChoices.find(name => normalizedName(name) === normalizedName(event.title));
    if (eventChoices.includes(choice) && events.length < eventFields.length) events.push({ choice, participants: event.participants });
    else others.push(event.title.replace(/\s+/g, ' ') + ' - ' + event.participants);
  }
  for (const [index, [nameId, participantsId]] of eventFields.entries()) {
    add('Evento ' + (index + 1), nameId, events[index]?.choice ?? null);
    addNumber('Participantes ' + (index + 1), participantsId, events[index]?.participants ?? null);
  }
  add('Outros eventos', 1767945121, others.length ? others.join('\n') : null);

  const audience = report.impact > 0 ? impactLabels[report.impactAudience] ?? null : null;
  add('Impacto', 315256826, audience);
  addNumber('Quantos participantes?', 2024397382, yesCount(report.impact));
  if (report.impact > 0 && !audience) {
    notes.push('O Google Forms aceita um único grupo etário para o Impacto. Reveja este campo quando houver vários grupos ou a ficha não indicar o grupo.');
  }
  addNumber('Adultos batizados', 557581597, yesCount(report.baptisms.adults));
  addNumber('Crianças/Adolescentes Batizados:', 936792749, yesCount(minorBaptisms(report.baptisms)));
  addNumber('Alunos que concluíram o CMC', 185173534, yesCount(report.cmc));
  if (others.length && url.href.length > 7000) {
    url.searchParams.delete('entry.1767945121');
    notes.push('O texto de Outros Eventos é demasiado longo para a ligação. Copie os eventos para esse campo.');
  }
  return { href: url.href, notes, answers, numericFields };
}
