Proposta técnica para uma igreja em Portugal continental. A interface e a API têm ciclos de publicação independentes. As regras e decisões de acesso residem no NestJS.

# Percurso de uma ficha

1. O assistente abre a interface estática no telemóvel. O navegador obtém a sessão e as permissões na API. O ecrã inicial apresenta «Registar culto», «Registar evento» e «Acolhimento».

2. O assistente escolhe a data e o culto, preenche as contagens e revê o total. A ficha pode ficar em rascunho no servidor. O envio exige confirmação da API. Uma falha de ligação mantém o formulário aberto e permite repetir o pedido sem duplicar o registo.

3. A secretaria vê o que aguarda validação, confere os componentes do total e aprova ou devolve com motivo. A aprovação, o registo de auditoria e a mudança de estado são gravados na mesma transação.

4. A vista semanal passa a incluir a ficha. Um segundo envio do mesmo pedido devolve o resultado anterior. Se outra pessoa tiver alterado a ficha, a aplicação pede para rever a versão mais recente.

# Componentes e repositório

- **apps/web** — Next.js App Router, TypeScript, Tailwind CSS e shadcn/ui. Usar [exportação estática](https://nextjs.org/docs/app/guides/static-exports) com rotas fixas e leitura no navegador. Os detalhes abrem em painéis na mesma página. O ficheiro publicado não contém contactos, chaves, dados do utilizador ou páginas geradas por pessoa.

- **apps/api** — NestJS em Node.js LTS com módulos de identidade, contactos, acolhimento, cultos, eventos, relatórios, importações, notificações e auditoria. Cada módulo separa controladores, regras de negócio e acesso à base de dados. Prisma e migrações em apps/api/prisma.

- **apps/api/worker** — processo separado da mesma imagem da API para tarefas agendadas, importações e envios. Usar PostgreSQL para persistir filas, prazos, tentativas e bloqueios. Evitar um serviço de filas adicional nesta escala.

- **packages/api-client** — cliente TypeScript gerado a partir do [contrato OpenAPI do NestJS](https://docs.nestjs.com/openapi/introduction). **packages/ui** reúne componentes e acessibilidade. **infra** contém o modelo de Compose e instruções de operação. **tests/e2e** cobre os percursos com Playwright.

- Fixar versões compatíveis e o ficheiro de dependências no repositório. Usar um workspace pnpm. Validar o pacote de leitura dos formatos .xlsx e .xlsm com os dois ficheiros antes de fixar a biblioteca. Gerar .xlsx com ExcelJS e PDF com uma biblioteca de renderização no servidor.

# Ecrãs e linguagem visual

Usar português de Portugal, datas DD/MM/AAAA, relógio de 24 horas e Europe/Lisbon. Proposta visual com fundo claro, azul-escuro para navegação e verde-petróleo para ações primárias. Reservar âmbar para pendências e vermelho para erros, sempre com texto. Não pressupor uma identidade oficial da igreja.

- **Entrada e conta.** Convite, início de sessão, segundo fator, recuperação de acesso e encerramento de sessões. Sem inscrição pública.

- **Painel.** Secretaria e administrador veem fichas pendentes, acolhimentos, aniversários e totais aprovados. O pastor vê os indicadores e aniversários autorizados. O assistente entra diretamente nas tarefas permitidas.

- **Agenda.** Pesquisa e filtros por estado e mês de aniversário. A ficha mostra dados básicos, relações, boas-vindas e ações permitidas. O arquivo fica separado da lista ativa. A exportação identifica os filtros e pede confirmação.

- **Acolhimento.** Formulário curto separado da contagem. Permite sair sem guardar dados pessoais. A secretaria revê potenciais duplicados, confirma autorização e regista as boas-vindas.

- **Cultos e eventos.** Teclado numérico, total atualizado e ação de envio sempre visível. Em eventos, os campos mudam por categoria. Na revisão, mostrar motivo da devolução, autor e última alteração. O assistente só consulta as próprias fichas operacionais.

- **Relatórios.** Separadores Semana, Mês e Ano. Mostrar períodos incompletos, totais, média por culto e evolução com tabela equivalente ao gráfico. Na semana, ordenar campos como no formulário da sede. No mês, mostrar versão, fecho e diferenças face à anterior.

- **Administração.** Utilizadores, perfis fixos, configuração da igreja, horários, destinatários, importações, auditoria e estado das tarefas. A secretaria não tem acesso a esta área.

- Validar as tarefas principais com largura de 360 px e em computador, teclado, leitor de ecrã, ampliação e mensagens de erro associadas ao campo. Distinguir carregamento, vazio, falha e ausência de permissão.

# Contratos principais

Prefixo /v1. Os caminhos abaixo descrevem a interface proposta. Cada operação verifica sessão, perfil, recurso e estado no servidor. Os dados privados não passam por reescritas da Vercel.

- **Sessões.** POST /auth/login, /auth/mfa, /auth/logout e /auth/recovery. GET /me devolve identidade e permissões. POST /users/invitations e PATCH /users/{id} ficam reservados ao administrador. Impedir a desativação do último administrador.

- **Agenda.** POST /contacts/search recebe filtros no corpo. POST /contacts cria, GET e PATCH /contacts/{id} consultam e alteram. POST /contacts/{id}/archive e /reactivate aplicam transições. DELETE /contacts/{id} exige administrador e confirmação reforçada. POST /relationships cria uma relação única.

- **Acolhimento.** POST /welcomes recebe nome, telefone e autorização. A resposta ao assistente é genérica para não revelar contactos já existentes. POST /welcomes/{id}/complete regista as boas-vindas pela secretaria ou administrador.

- **Fichas.** POST /services e /events cria rascunhos. PATCH atualiza por identificador. As ações /submit, /return e /approve são POST. Cada escrita inclui a versão esperada e uma chave de repetição para que um toque duplo não crie outra ficha.

- **Exemplo de envio.** Uma ficha com 75 adultos no auditório, incluindo 16 voluntários, 13 crianças, 3 voluntários das salas e 11 visitantes devolve 59 adultos sem voluntários, 19 voluntários, 13 crianças e 11 visitantes. O total de 102 só entra nos relatórios após aprovação.

- **Relatórios.** GET /reports/weekly, /monthly e /annual recebem período. POST /months/{month}/close e /reopen devolvem o estado da versão. GET /months/{month}/versions lista o histórico. POST /exports gera o ficheiro autorizado. A secretaria confirma manualmente o envio externo.

- **Importação.** POST /imports recebe ficheiro e tipo. GET /imports/{id} mostra progresso e conflitos. POST /imports/{id}/commit exige revisão válida e devolve contagens de novos, atualizados, ignorados e rejeitados.

- **Alertas.** GET /birthdays devolve apenas campos autorizados. PUT /notification-rules configura a agenda. GET /notifications lista avisos do utilizador. GET /audit fica reservado ao administrador.

- **Respostas.** Usar 201 para criação, 202 para tarefas, 401 para sessão inválida, 403 para ação proibida, 409 para versões incompatíveis ou mês fechado e 422 para erros de campos. Devolver código, mensagem em português, campos afetados e identificador técnico, sem valores pessoais nos erros. Paginar listas e limitar os tamanhos de pedido.