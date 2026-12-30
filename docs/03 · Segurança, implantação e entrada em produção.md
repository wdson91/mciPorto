Plano proposto de execução. Os serviços e domínios reais só serão configurados durante a implementação. A produção depende dos testes abaixo e da validação dos fornecedores pela igreja.

# Segurança e privacidade

- **Identidade.** Usar autenticação gerida no NestJS com biblioteca mantida, por exemplo Better Auth após teste de integração. Criar o primeiro administrador por procedimento único no servidor. Usar convites de utilização única com expiração, segundo fator para todos os perfis e códigos de recuperação. Revogar sessões ao mudar perfil, desativar conta ou recuperar acesso. Seguir as [recomendações de autenticação da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

- **Domínios.** Propor app e api como subdomínios do mesmo domínio controlado pela igreja, ambos com HTTPS. Usar cookie de sessão exclusivo da API com Secure, HttpOnly e SameSite adequado. Restringir CORS à origem exata da aplicação, validar origem e exigir proteção [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) nas alterações. Testar nos navegadores móveis reais. Não permitir que versões de pré-visualização acedam à API de produção.

- **Autorização.** Negar por defeito, validar o perfil e o recurso em cada pedido. Aplicar limites a tentativas de acesso, exportações e importações. Nunca expor credenciais ou ligações à base de dados na aplicação web. Registar ações administrativas e acessos a exportações sem guardar o conteúdo.

- **Dados privados.** Não guardar contactos no armazenamento persistente do navegador. Usar respostas privadas sem cache, códigos opacos e rotas estáticas. Desativar gravação de sessão, rastreadores e telemetria com conteúdo pessoal. Examinar os pedidos de rede e registos, incluindo em erros.

- **RGPD.** Antes da migração, a igreja valida finalidade, minimização, fundamentos aplicáveis dos artigos 6.º e 9.º, menores, prazos, acesso, retificação, oposição e eliminação. Registar fornecedores, contratos, transferências e necessidade de avaliação de impacto. O prazo de 12 meses é uma decisão operacional a validar. Referência no [texto do RGPD](https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX:32016R0679).

- **Vercel.** Verificar elegibilidade do projeto institucional no [plano Hobby](https://vercel.com/legal/terms) e o [acordo de tratamento de dados](https://vercel.com/legal/dpa). Testar que pedidos, URLs, nomes de rotas, erros e metadados não enviam categorias especiais à plataforma. Se a utilização for incompatível, suspender a publicação e submeter à igreja a opção de servir a mesma interface estática no Traefik da VPS.

- **Comunicações.** Propor email com aviso genérico e ligação ao painel autenticado. Evitar nomes, idade, telefone e referência religiosa no assunto. O botão do WhatsApp prepara texto mínimo, revisto pelo utilizador antes do envio. Validar o destinatário e não incluir listas de contactos em URLs. Rever os fornecedores e a política de comunicação antes da ativação.

# Infraestrutura

1. Inventariar a VPS, memória, CPU, espaço, política de atualizações e monitorização. Identificar rede Docker do Traefik, entrada HTTPS, emissão de certificados, regras de encaminhamento e domínio disponível. Não substituir o proxy existente.

2. Criar ambientes separados de desenvolvimento, testes e produção. Usar dados sintéticos fora de produção. Manter segredos do backend fora do repositório, com permissões restritas. A interface pública recebe apenas configuração não confidencial, como a origem da API.

3. Propor um projeto Docker Compose com api, worker, postgres e tarefa de backup. Só a API integra a rede do Traefik. PostgreSQL usa volume persistente, rede interna e contas separadas para aplicação, migrações e backup. O worker necessita de saída controlada para email. Usar o [modelo de redes do Docker Compose](https://docs.docker.com/compose/how-tos/networking/) e confirmar a [rede selecionada pelo Traefik](https://doc.traefik.io/traefik/reference/routing-configuration/other-providers/docker/).

4. Executar na integração contínua a verificação de tipos, análise estática, testes, migrações sobre uma base temporária, comparação de contratos OpenAPI e construção da interface estática e imagem do backend. Identificar imagens pela revisão do código. Não publicar ambientes de pré-visualização com dados reais.

5. Antes da atualização, validar uma cópia recuperável. Fazer migrações aditivas compatíveis com a versão anterior. Publicar API e worker, verificar disponibilidade e depois publicar o frontend. Remover colunas antigas apenas numa versão posterior e com cópia verificada.

6. Se a verificação falhar, voltar à imagem anterior e à publicação anterior do frontend. Suspender tarefas incompatíveis. Separar reversão de código de restauro de dados. Uma restauração que possa perder alterações exige decisão do responsável e plano de reconciliação.

# Operação e contingência

- **Agendamento.** O worker verifica tarefas pendentes no fuso Europe/Lisbon. Validar transições de horário e testar falha durante o envio. Usar uma chave por ocorrência, canal e destinatário. Para casamentos, usar o identificador do casal. Se o fornecedor não confirmar a entrega, conferir o estado antes de repetir. Marcar exceções para revisão.

- **Monitorização.** Expor verificações mínimas de disponibilidade e prontidão, sem versões ou segredos. Acompanhar falhas da API, espera da fila, espaço em disco, certificados, envio de email e idade da última cópia. Alertar o administrador por canal independente quando possível. Usar limites de recursos para proteger os restantes serviços da VPS.

- **Cópias de segurança.** Proposta de [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html) diário em formato personalizado às 04h00 de Lisboa. Encriptar antes de enviar para armazenamento independente na UE e guardar chaves fora da VPS. Reter 30 cópias diárias como proposta inicial, sujeita à política de privacidade. Guardar também a configuração necessária à recuperação e instruções para recriar permissões.

- **Recuperação.** A periodicidade diária dá um objetivo de perda de até cerca de um dia se as cópias forem válidas. Alertar após uma execução falhada. Propor recuperação em quatro horas, a confirmar por ensaio. Uma cópia concluída sem teste de restauro não demonstra esse objetivo.

- **Ensaio.** Antes do lançamento e trimestralmente, restaurar em ambiente isolado sem envio externo, reaplicar eliminações e suspensões posteriores à cópia, conferir fichas e versões, invalidar sessões antigas e reconciliar os envios antes de reativar o worker. Documentar tempo, diferenças e ações corretivas.

- **Contingência no domingo.** Se a VPS ficar indisponível, anotar os totais agregados e introduzi-los depois. Conferir se já existe ficha para a mesma data e ordem. Não circular listas de visitantes por canais informais.

# Sequência de execução e provas de conclusão

## 1. Validar a infraestrutura e um percurso completo

Confirmar domínios, fornecedores e restrições contratuais. Com dados fictícios, uma conta de assistente envia uma ficha de 102 presenças pelo telemóvel. A secretaria aprova e o relatório semanal passa de zero fichas aprovadas para uma. Testar também a rejeição de uma aprovação feita pelo assistente.

## 2. Completar identidades, agenda e acolhimento

Implementar convites, quatro perfis, relações, arquivo, eliminação e histórico administrativo. Demonstrar que dois homónimos permanecem distintos, um casal gera um aviso, um contacto reativado não é eliminado e 4 acolhimentos não alteram a contagem de 11 visitantes.

## 3. Concluir cultos, eventos e fechos

Validar devoluções, concorrência, contagens por categoria e exportações. Confirmar a versão atual do formulário com a secretaria. Testar uma semana entre dois anos, três eventos mais um adicional e a reabertura mensal com preservação do PDF e totais anteriores.

## 4. Ensaiar a migração permanente

Testar primeiro modelos sintéticos. Com autorização da igreja e ambiente protegido, executar pré-visualização dos dois ficheiros. Reconciliar os indicadores do documento de dados, repetir a carga e provar que não houve duplicações. Documentar exceções para decisão da secretaria.

## 5. Ativar comunicações e recuperação em ambiente de teste

Simular indisponibilidade de email, repetição do agendador, alteração de fuso, mudança de destinatário e retirada de autorização. Comprovar que operações de arquivo e eliminação também se mantêm após o restauro. Medir a recuperação da base de dados.

## 6. Validar e publicar

A secretaria compara um domingo e um fechamento com os registos de referência. O administrador verifica os perfis, alertas, custos, acessos de recuperação e a reversão da implantação. Só ativar notificações reais após revisar destinatários. Manter o Excel de origem em acesso restrito durante a conferência e aplicar depois a política de retenção.

# Entregáveis previstos para a implementação

- Repositório com aplicação web, API, worker, migrações, configuração de exemplo sem segredos, contratos OpenAPI, testes e fluxo de publicação.

- Instruções para Docker Compose e Traefik, recuperação de acesso, backup, restauro e reversão, com responsáveis e contactos de contingência definidos pela igreja.

- Guias breves por perfil, relatório de reconciliação da migração, matriz de testes e registo dos resultados de homologação. O plano não comprova que estes testes já foram executados.