Modelo lógico proposto para PostgreSQL. Os nomes técnicos orientam as migrações. Restrições na base de dados complementam as validações da API.

# Identidade e operação

Usar UUID como identificador, instantes em UTC, datas civis sem hora para nascimento, casamento e culto. Registos editáveis recebem número de versão. Guardar o dia local do culto mesmo quando a aprovação ocorre noutra semana.

- **users** — email normalizado único, nome, perfil fixo, estado e datas de criação e desativação. **sessions**, **accounts**, **verification_tokens** e **mfa_factors** pertencem ao módulo de autenticação. Separar contas de acesso dos contactos da igreja.

- **church_settings** — um registo para igreja local, fuso, idioma e ligação autorizada ao formulário. **audit_log** — data, utilizador, ação, tipo de recurso, identificador técnico, resultado e motivo codificado. Excluir nomes, contactos, palavras-passe e conteúdo das fichas dos registos técnicos.

- **jobs** — tipo, estado, instante de execução, limite de tentativas, bloqueio temporário e chave única de operação. **outbox** — ações externas pendentes gravadas na mesma transação da alteração de negócio. **deliveries** — destinatário interno, canal, chave da ocorrência, estado e referência do fornecedor.

# Agenda e relações

- **contacts** — nome, data de nascimento opcional, telefone, email opcional, data de boas-vindas, notas restritas, situação, data de arquivo e data prevista de eliminação. Indexar nome normalizado, estado e mês/dia de nascimento. Nome e telefone não são únicos porque há homónimos e famílias que partilham números.

- **welcome_requests** — dados mínimos de acolhimento, versão do aviso apresentado, autorização, data e estado da revisão. Não incluir identificador de culto. Ao concluir, ligar ao contacto confirmado e remover a cópia redundante dos dados. Na ausência de autorização, a proposta é permitir só a contagem anónima.

- **contact_permissions** — finalidade, fundamento documentado, estado, data e versão da informação prestada. Retirar a autorização para contacto impede novos envios para aquela finalidade. Não inferir autorização de comunicação a partir de uma linha do Excel.

- **relationships** — contacto de origem, destino e tipo. Impedir que a pessoa seja relacionada consigo mesma. Para relações simétricas, ordenar os dois identificadores e impedir duplicações. Para filiação, guardar uma direção e calcular a inversa.

- **marriages** — par único, data e estado. Gerar uma ocorrência de aniversário por casamento. Uma relação mencionada em notas sem identificação segura vai para revisão. Não criar familiares automaticamente.

- **notification_rules** e **rule_recipients** — tipo de data, frequência, antecedência, hora local, canais e utilizadores autorizados. No calendário, distinguir aniversário pessoal de casamento. Para 29 de fevereiro, propor 28 de fevereiro em anos comuns, com indicação da data original.

## Arquivo e eliminação

O arquivo suspende os avisos pendentes e calcula o vencimento em 12 meses de calendário. Proposta de aviso ao administrador 30 dias antes. A reativação cancela a tarefa. Um novo arquivo inicia novo prazo.

No vencimento, bloquear o registo, confirmar que continua arquivado e apagar os dados identificáveis e dependências, incluindo relações e tarefas pendentes. Preservar os contactos dos familiares e estatísticas agregadas. Manter um registo mínimo de eliminações separado da cópia restaurada para reaplicar essas operações após recuperação. Rever a necessidade e o prazo desse registo com a igreja.

# Cultos, eventos e relatórios

- **services** — data local, ordem do culto no domingo, estado, autor, revisor e versão. Chave única por data e ordem. **service_counts** — uma linha por culto com adultos do auditório, voluntários incluídos, voluntários das salas, crianças do auditório, crianças MCI Kids e visitantes. Não criar tabela de presenças nominais.

- **events** — data, categoria, responsável, total de participantes, observações, estado, autor e revisor. **event_metrics** — evento, indicador, grupo etário e quantidade. Aceitar apenas combinações adequadas à categoria. Separar batismos e conclusões de curso da contagem de participantes.

- **sheet_reviews** — ficha de culto ou evento, versão, ação, autor, motivo e instante. Exigir exatamente uma referência de ficha. Transições propostas de rascunho para pendente, depois aprovada ou devolvida. Permitir corrigir uma devolvida e reenviar. A alteração de uma aprovada exige nova validação.

- **monthly_closures** — mês, estado e versão atual. **report_versions** — mês e número únicos, indicadores agregados congelados, versão das regras, data, autor e motivo de reabertura. Preservar o histórico sem dados pessoais de visitantes. **report_submissions** — período, versão ou resumo dos totais e confirmação manual da secretaria.

## Cálculos e verificações

1. Adultos sem voluntários correspondem aos adultos do auditório menos os voluntários incluídos nesse grupo. O número de voluntários incluídos não pode superar o de adultos. Os voluntários das salas contam à parte.

2. O total soma adultos sem voluntários, todos os voluntários, crianças do auditório, crianças MCI Kids e visitantes. Cada pessoa entra numa categoria. Valores inteiros e não negativos. Distinguir campo por preencher de zero confirmado.

3. Um domingo sem ficha não entra no denominador da média. Se nenhum culto estiver aprovado, mostrar «Sem dados». Se ainda houver fichas pendentes, indicar o período incompleto e pedir a sua resolução antes do fecho.

4. A semana inicia na segunda-feira e termina no domingo. No mês e no ano, agrupar pela data do culto ou evento. Consolidar a última versão válida de cada mês fechado. Identificar meses em aberto como provisórios e nunca somar duas versões.

5. Ao fechar, bloquear o mês durante a transação e guardar a versão. Após reabertura justificada, conservar o documento anterior e sinalizar as semanas cujo envio possa exigir correção. A nova versão fica disponível após novo fecho. Não enviar dados à sede automaticamente.

6. No formulário semanal, mostrar igreja local, intervalo, cultos e contagens obrigatórias. Preencher até três pares de evento e participantes e preparar os restantes para «Outros Eventos». Mostrar Impacto, batismos e CMC separadamente. Se uma categoria histórica não tiver discriminação suficiente, marcar para revisão em vez de a inventar.

# Importação permanente

- **import_batches** — tipo, resumo criptográfico do ficheiro, modelo, estado, autor e contagens. **import_rows** — lote, linha, resultado e referência de destino. Manter dados brutos apenas na área temporária de revisão, com acesso restrito e limpeza automática. Não conservar cópias integrais dos ficheiros como histórico.

1. O administrador envia a agenda .xlsm ou o plano .xlsx diretamente à API. Verificar formato e limites de tamanho e expansão. Ler valores sem executar macros, fórmulas ou ligações externas. Identificar folhas e colunas pelo modelo e pelos cabeçalhos.

2. Na folha CONTATO, mapear dados pessoais e datas válidas. Submeter a revisão notas de parentesco, datas ambíguas e campos adicionais como NIF e cursos. Por defeito, excluir campos sem finalidade confirmada e indicar no resumo o que não foi importado.

3. Em PLANO ANUAL, ler as linhas de contagem, nunca o resumo filtrado. Excluir nomes de visitantes dos registos de frequência. Não inferir datas de nascimento, dados de consentimento, distribuição de crianças ou cultos com zero pessoas a partir de células vazias.

4. Pré-visualizar diferenças. Ignorar lote idêntico já confirmado. Para ficheiros corrigidos, comparar com a origem e os dados atuais. Solicitar confirmação em correspondências ambíguas, períodos fechados ou contactos arquivados. Exigir reabertura antes de alterar meses fechados.

5. Confirmar em transação e gerar resumo por linha. A secretaria ou administrador valida o histórico antes de o incluir nos relatórios. Não disparar lembretes retroativos durante a migração. Nas exportações, gravar campos livres como texto para evitar interpretação como fórmulas.

# Critérios de aceitação com os ficheiros de 2026

- Contabilizar as 192 linhas da agenda, incluindo as exceções. Há 191 nomes distintos, 19 datas atípicas e duas em falta. A revisão pode alterar o número final de contactos. Repetir a importação não cria duplicados.

- Reconciliar 35 cultos preenchidos e 2.441 presenças, com 17 domingos sem lançamento. Agosto tem cinco domingos, 214 adultos sem voluntários, 79 voluntários, 24 crianças e 16 visitantes. Resultado esperado de 333 presenças e média de 66,6. Rejeitar o resumo incorreto de 21 visitantes.

- Uma ficha com 11 visitantes e quatro pedidos de acolhimento mantém 11 visitantes mesmo após alterações na agenda. Uma consulta ao histórico de cultos não deve revelar quem compareceu.