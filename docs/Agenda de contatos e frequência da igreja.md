A igreja vai usar uma agenda comum para acolher pessoas e lembrar aniversários. Os assistentes registam cultos e eventos no telemóvel. A secretaria valida os dados uma vez para preparar o envio semanal à sede, fechar o mês e acompanhar o ano.

# Plano técnico para revisão

A interface estática em Next.js fica na Vercel gratuita. A API NestJS e o PostgreSQL ficam na VPS existente na União Europeia, com Docker Compose e Traefik. A VPS executa as automações e o backup diário.

## Documentos de implementação

- [01 · Arquitetura, interface e contratos da API](https://chatgpt.com/space/page_f698583c6bcc819189aa0d417f87ae82)

- [02 · Modelo de dados, migração e regras de negócio](https://chatgpt.com/space/page_3991ca0d504c8191a1edb7ae5cb5e827)

- [03 · Segurança, implantação e entrada em produção](https://chatgpt.com/space/page_e78221ff67608191b43543215fcba8cf)

## Sequência proposta

1. Validar o alojamento e demonstrar o percurso de uma ficha de 102 presenças, desde a entrada no telemóvel até à aprovação pela secretaria.

2. Completar contas, permissões, agenda, relações familiares e acolhimento.

3. Concluir eventos, indicadores, relatórios e fechos com versões.

4. Ensaiar a importação dos dois ficheiros e reconciliar os totais antes da migração definitiva.

5. Testar lembretes, eliminação de dados, cópias de segurança e recuperação.

6. Validar com a secretaria um domingo e um fecho mensal antes da publicação.

## Condições para publicar

- Confirmar a elegibilidade da Vercel gratuita e o tratamento de dados pelos fornecedores, incluindo os metadados. Se houver incompatibilidade, decidir com a igreja se a interface também passa para a VPS.

- Validar a versão do formulário semanal, a política de privacidade, os campos autorizados na importação e os destinatários dos avisos.

- Confirmar domínios, configuração do Traefik, capacidade da VPS, fornecedor de email e armazenamento externo. A proposta não pressupõe custo adicional zero.

- Aprovar os ensaios de acesso, migração, restauro e reversão. A escolha de bibliotecas, prazos adicionais e metas operacionais nos documentos técnicos é uma recomendação para revisão.

# Escopo

- Atender uma única igreja com vários usuários e quatro perfis fixos, sem personalização de permissões por usuário.

## Perfis e permissões

- **Administrador.** Tem todos os acessos da secretaria e exclusividade para gerenciar usuários, importar planilhas, configurar o sistema, consultar a auditoria e excluir contatos definitivamente.

- **Secretaria.** Acessa o painel geral, gerencia contatos, consulta aniversários, cadastra visitantes, registra e aprova cultos e eventos, consulta relatórios e exporta dados.

- **Pastor.** Consulta o painel geral, os aniversários e os relatórios.

- **Assistente.** Registra cultos e eventos pelo celular e cadastra visitantes.

## Agenda e lembretes

- Registrar nome completo, nascimento, telefone, e-mail opcional, data de boas-vindas e notas para distinguir homônimos. Manter a lista de participantes ativos atualizada.

- Ao arquivar um contato, retirá-lo da agenda ativa e suspender os lembretes. O administrador pode excluí-lo definitivamente antes do prazo.

- Avisar o administrador antes do vencimento e excluir automaticamente os dados pessoais após 12 meses de arquivamento. A reativação cancela a exclusão programada.

- **Teste proposto.** Ao vencer o prazo, conferir que a pessoa continua arquivada, remover seus dados e vínculos sem excluir os cadastros dos familiares e verificar que os totais dos cultos e as versões dos relatórios agregados permanecem iguais.

- Relacionar os cadastros de cônjuges, pais, filhos, outros familiares e amigos. Mostrar o vínculo na ficha de cada pessoa para ajudar a distinguir homônimos.

- Registrar a data de casamento do casal. Cada aviso programado deve incluir o casal uma única vez por destinatário e canal, mesmo quando os dois cônjuges estão na agenda.

- Mostrar os aniversariantes do mês e enviar lembretes automáticos à pessoa responsável, tanto no sistema quanto por e-mail.

- O administrador pode ativar ou desativar resumos mensais e semanais, avisos no próprio dia e lembretes antecipados. Para cada frequência, define horários e destinatários.

- Oferecer um botão que abre o WhatsApp com uma mensagem pronta para encaminhar ao pastor. A pessoa responsável revisa e confirma o envio manualmente.

- Permitir a exportação da agenda para Excel a qualquer momento.

- Disponibilizar ao administrador uma ferramenta permanente para importar a agenda de contatos (.xlsm) e o histórico de cultos (.xlsx), tanto na implantação quanto em cargas futuras.

## Cultos e relatórios

- Os assistentes preenchem a ficha do culto pelo celular. A secretaria ou o administrador aprova cada ficha antes de sua inclusão nos relatórios.

- **Semanal.** Consolidar as fichas de segunda-feira a domingo para o [Formulário Semanal MCI](https://docs.google.com/forms/d/e/1FAIpQLSeEABqGyr1HZRUCayXu_Ps19cnINj0K8L3Z7cWFoLhvkd7AYg/viewform). Mostrar datas, igreja local, número de cultos de domingo, adultos sem voluntários, voluntários, crianças no auditório, crianças no MCI Kids e visitantes. A secretaria pode copiar os indicadores e abrir o formulário para envio manual. Confirmar os campos antes da publicação, pois o modelo vinculado à planilha de 2026 ainda indica 2025.

- **Mensal.** Consolidar as fichas aprovadas para fechamento e exportação em Excel e PDF.

- **Anual.** Consolidar os indicadores dos cultos do ano. A proposta é usar a data de cada culto nos totais mensais e anuais para evitar duplicações em semanas que atravessam dois períodos.

- Bloquear alterações ao fechar o mês. A secretaria ou o administrador pode reabri-lo mediante justificativa. Ao fechar novamente, gerar uma nova versão do relatório e manter a anterior intacta. O reenvio à sede continua manual.

- Contar os visitantes separadamente e somá-los uma única vez ao total. Os campos de adultos e crianças excluem visitantes.

- Na primeira visita, oferecer pelo celular um cadastro opcional de acolhimento com nome, telefone e autorização para contato. A secretaria registra a data das boas-vindas e pode converter o visitante em participante ativo.

- Guardar apenas contagens de frequência por culto. Não vincular visitantes ou participantes às presenças individuais. Na importação histórica, ignorar os nomes de visitantes nas fichas dos cultos. A agenda continua sendo a fonte dos contatos.

- Manter a contagem independente da agenda. Se 4 de 11 visitantes deixarem dados, a ficha registra 11 visitantes e a secretaria recebe 4 cadastros para revisar. Atualizar a agenda depois não altera a frequência daquele domingo.

## Eventos e indicadores da sede

- Assistentes, secretaria e administrador podem registar eventos. Como nos cultos, o resultado só entra nos relatórios após aprovação da secretaria ou do administrador.

- Registar cada evento com data, categoria, responsável, número de participantes e observações. Consolidar automaticamente os resultados nos relatórios semanais, mensais e anuais, separados da frequência dos cultos.

- Distinguir participantes de eventos e do Impacto, batismos por faixa etária e alunos que concluíram o CMC. Usar totais agregados, sem listas nominais de participantes.

- **Teste proposto.** Se um culto tiver 102 presenças e um evento da mesma semana reunir 30 pessoas, mostrar os dois valores separadamente. Se ocorrerem dois batismos no culto, o total do culto continua a ser 102.

# Arquitetura e produção

A Vercel gratuita hospeda a interface estática em Next.js. A API NestJS e o PostgreSQL ficam na VPS existente, localizada na União Europeia.

## Portugal continental

A igreja fica em Portugal continental. A proposta é usar português de Portugal, datas em DD/MM/AAAA, indicativo +351 por padrão e fuso Europe/Lisbon. Testar um lembrete às 09h nas mudanças de horário de verão e inverno.

- **Limite contratual.** O [acordo de tratamento da Vercel, anexo 1, secção 6](https://vercel.com/legal/dpa) proíbe incluir categorias especiais nos dados do cliente. Manter a agenda, autenticação, relatórios e operações com dados pessoais na VPS. Antes de usar o Hobby, verificar o enquadramento do projeto nos [termos de uso não comercial](https://vercel.com/legal/terms).

- **Privacidade.** A presença identificada numa igreja pode revelar convicções religiosas. Antes de importar ou recolher dados, documentar por finalidade a base do artigo 6.º e, quando aplicável, a condição do artigo 9.º do [RGPD](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX:32016R0679). A exceção do artigo 9.º, n.º 2, alínea d), não abrange automaticamente visitantes ocasionais. Validar também o aviso de privacidade, a retenção e o processo para retirar o consentimento.

## Funcionamento em produção

- A Vercel entrega os arquivos estáticos. O navegador envia os dados diretamente à API NestJS da VPS por HTTPS. Apenas o servidor acessa o PostgreSQL pela rede privada.

- Administrar a API NestJS e o PostgreSQL com Docker Compose pelo terminal da VPS.

- Reutilizar o Traefik existente para encaminhar o tráfego HTTPS à API NestJS.

- **Proposta de implantação.** Ligar a API à rede do Traefik e à [rede privada do Compose](https://docs.docker.com/compose/how-tos/networking/). Manter o PostgreSQL apenas na rede privada, com volume persistente e sem publicar a porta no servidor. Se o Traefik usar o provedor Docker, indicar a [rede do proxy](https://doc.traefik.io/traefik/reference/routing-configuration/other-providers/docker/) nas etiquetas da API. Confirmar a rede, o domínio e a configuração TLS existentes antes da implantação.

- **Teste de aprovação.** Ao enviar uma ficha pelo celular, o assistente deve conseguir gravá-la, mas não aprová-la. A API confere o perfil e permite a aprovação pela secretaria ou pelo administrador. Verificar no navegador que formulários, arquivos e dados da agenda não passam pela Vercel, inclusive em URLs e telemetria.

- Agendar na VPS as verificações de lembretes no horário de Lisboa e a rotina diária de exclusão. Registrar falhas, retomar pendências e evitar duplicações.

## Backup e recuperação

- Fazer backup automático diário do PostgreSQL. Se as cópias forem concluídas a cada 24 horas, uma falha pode exigir refazer até um dia de alterações.

### Medidas propostas

- Guardar cópias encriptadas fora da VPS, em armazenamento independente na União Europeia, e alertar o administrador se uma cópia falhar. Confirmar o destino, a retenção, os custos e a capacidade disponível antes da implantação.

- Testar o restauro num ambiente isolado antes da entrada em produção. Conferir os totais e versões de relatórios, reaplicar exclusões posteriores à cópia e impedir o reenvio de lembretes já enviados.

# Pontos de atenção nas planilhas

- **Agenda.** Há 192 registros e 191 nomes distintos. A proposta é revisar possíveis duplicidades, 19 datas atípicas e duas ausentes antes de ativar os lembretes.

- **Reimportação proposta.** Mostrar registros novos, inalterados e divergentes antes de salvar. Pedir revisão de conflitos sem unir pessoas apenas pelo nome nem sobrescrever fichas aprovadas automaticamente.

- **Contatos arquivados.** Se uma planilha antiga incluir alguém já arquivado, a proposta é manter o cadastro inativo até que uma pessoa autorizada confirme a reativação.

- **Teste proposto.** Importar duas vezes os mesmos arquivos deve manter as 192 linhas da agenda rastreáveis e os 35 cultos com 2.441 presenças, sem duplicar registros ou criar cultos nos 17 domingos sem lançamento.

- **Frequência.** Na aba PLANO ANUAL, Z5 mostra 21 visitantes de março no resumo de agosto. Como teste, os cinco domingos de agosto devem somar 16 visitantes e 333 presenças. Há 17 domingos sem lançamento que aparecem com zero.

- **Teste da ficha.** No primeiro domingo, 75 adultos no auditório, 13 crianças, 3 voluntários das salas e 11 visitantes somam 102 presenças. Os 16 voluntários do auditório já estão entre os 75 adultos.

# Critérios propostos para entrada em produção

- **Acessos.** Testar os quatro perfis na interface e diretamente na API. Recusar tentativas de aprovação e exportação por assistentes e de alteração pelo pastor. Confirmar que desativar uma conta encerra o acesso.

- **Relatórios.** Verificar que um evento pendente não entra nos totais. Após aprovação, incluí-lo uma única vez nos três períodos, sem alterar a frequência do culto. Reabrir um mês, corrigir os dados e conferir as duas versões.

- **Operação.** Ensaiar a importação repetida, o envio de lembretes sem duplicação, a exclusão após 12 meses e o restauro de uma cópia diária. Validar o formulário da sede, a privacidade e as condições de hospedagem antes de usar dados reais.

