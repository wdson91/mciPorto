# Operação na VPS

## Preparação

Confirme os subdomínios HTTPS da interface e da API, no mesmo domínio registável, a rede externa do Traefik, o entrypoint, o resolver de certificados e o intervalo IP de confiança do proxy. Verifique a capacidade da VPS. Defina um responsável pela gestão de credenciais, um contacto de contingência da secretaria e um canal independente para alertas do backup antes de ativar produção.

Valide o aviso de privacidade, a base para cada finalidade, a retenção, os fornecedores e o formulário oficial com a igreja. O formulário publicamente acessível ainda identifica o modelo como 2025, embora já apresente as contagens e categorias previstas. A configuração mantém a confirmação dos campos pendente até à validação da secretaria. [Formulário Semanal MCI](https://docs.google.com/forms/d/e/1FAIpQLSeEABqGyr1HZRUCayXu_Ps19cnINj0K8L3Z7cWFoLhvkd7AYg/viewform)

A configuração Vercel serve apenas a exportação estática. Verifique o enquadramento do plano Hobby e do tratamento de metadados. O mesmo diretório estático pode ser alojado na VPS se a opção Vercel não for aprovada. [Termos de Serviço da Vercel](https://vercel.com/legal/terms) · [Acordo de tratamento da Vercel](https://vercel.com/legal/dpa)

## Publicação

1. Crie um ficheiro de ambiente protegido a partir de `.env.example`. Gere palavras-passe distintas e compatíveis com URLs para o dono, a aplicação e o backup. Guarde a chave `JWT_SECRET` com as credenciais de recuperação. Use a origem pública exata em `WEB_ORIGIN`. Nas atualizações a partir da versão com segundo fator, gere uma nova `JWT_SECRET`. A migração encerra as sessões anteriores e mantém as palavras-passe.
2. Configure o destino de armazenamento independente na UE e monte o ficheiro de configuração do rclone, com permissões de leitura para o contentor. Defina a chave pública do age em `BACKUP_AGE_RECIPIENT`. Guarde a chave privada fora da VPS e restrinja o acesso. Defina `BACKUP_ALERT_URL` para o canal aprovado e configure a política de expiração no destino.
3. Identifique cada imagem por versão com `MCI_RELEASE`. Na raiz do projeto execute `docker compose --env-file .env -f infra/compose.yaml --profile backup up -d --build`. A migração antecede o arranque da API, do worker e da cópia. O PostgreSQL permanece na rede privada.
4. Confirme `/health/live` e `/health/ready` no domínio da API e verifique a primeira cópia recuperável. Crie o primeiro convite com `docker compose --env-file .env -f infra/compose.yaml exec api node apps/api/src/bootstrap.cjs EMAIL NOME`. Entregue o código por canal privado.
5. Construa a interface com `NEXT_PUBLIC_API_ORIGIN=https://api.example.org pnpm build`, usando o domínio real. Na Vercel use a raiz do projeto e a mesma variável. Publique `apps/web/out`. Confirme uma sessão em HTTPS e verifique que pedidos, ficheiros e dados privados seguem diretamente para a API. Restrinja acessos a pré-visualizações.
6. Valide o percurso do assistente, a revisão da secretaria e o fecho mensal com dados sintéticos. Ative SMTP e regras de envio só depois de aprovar destinatários e de concluir o ensaio de restauro.

## Recuperar uma conta

Um administrador pode emitir um novo convite para definir outra palavra-passe e revogar as sessões existentes. Se for o único administrador e estiver sem acesso, execute no servidor `docker compose --env-file .env -f infra/compose.yaml exec api node apps/api/src/recover-admin.cjs EMAIL`. Entregue esse convite por canal privado.

## Cópias e restauro

O contentor de backup tenta produzir uma cópia diária após as 04h00 de Lisboa. O ficheiro `daily/AAAA-MM-DD.dump.age` contém um `pg_dump` em formato personalizado encriptado com age. O ficheiro separado `recovery/latest.json.age` guarda as referências mínimas de eliminação, o estado atual das contas e referências de e-mails enviados ou de resultado incerto. A rotina sincroniza-o aproximadamente a cada minuto quando o armazenamento está disponível.

1. Prepare um PostgreSQL isolado e vazio. Mantenha API e worker de produção sem acesso a essa base durante o ensaio. Selecione a cópia e o registo de recuperação disponíveis no destino independente. Confirme o instante da última sincronização.
2. Transfira os dois ficheiros através do rclone. Desencripte-os num diretório protegido com a chave privada de recuperação. Use `pg_restore --exit-on-error --no-owner --no-acl` para carregar a base vazia com as funções de acesso já preparadas. Corra as migrações aplicáveis à versão que vai arrancar.
3. Aponte `DATABASE_URL` para a base restaurada e execute `node apps/api/src/restore-recovery.cjs /caminho/protegido/recovery.json`. O procedimento reaplica eliminações e suspensões, invalida sessões e mantém os envios sem confirmação em revisão. As contas com credenciais substituídas após a cópia ficam a aguardar um novo convite de recuperação.
4. Confira totais, versões, contas suspensas, contactos eliminados e avisos. Reconcilie o intervalo entre a última sincronização e a falha com o registo operacional e os registos do fornecedor de e-mail. Meça o tempo até à validação e registe o resultado. Só depois de finalizar a revisão permita comunicações no ambiente recuperado.
5. Aplique a política de retenção no destino de armazenamento. A proposta operacional é reter 30 cópias diárias. Restrinja o acesso aos ficheiros de trabalho desencriptados e aplique a política de eliminação no fim do ensaio.

## Reversão de publicação

Antes de atualizar, confirme uma cópia recuperável. Publique a nova revisão da API e do worker, valide a prontidão e só depois publique a interface. Se a atualização falhar, volte à revisão anterior da imagem e à exportação estática anterior, desde que compatíveis com as migrações aplicadas. Se for necessário restaurar dados, confirme a perda potencial e a reconciliação com o responsável da igreja antes da substituição da base.

## Decisões de implementação

- O PostgreSQL guarda registos por coleção com índices de utilizador, data de culto e arquivo. O adaptador `pg` aplica migrações SQL em `apps/api/prisma` e serializa as operações da igreja para manter revisões, fechos, auditoria, importações e trabalhos consistentes.
- A leitura de planilhas usa apenas folhas, textos e valores em cache dos modelos autorizados, com limites de ficheiro e expansão. A pré-visualização é criada no pedido e expira após sete dias. A confirmação descarta os dados temporários e mantém as referências por linha.
- O processamento de lembretes e retenção é feito pelo worker. As ocorrências persistidas evitam duplicações em novas execuções. Uma entrega SMTP de resultado incerto fica assinalada para revisão na área de tarefas.
