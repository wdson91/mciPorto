# Reconciliação e homologação

## Planilhas de 2026

| Indicador | Valor reconciliado |
| --- | ---: |
| Linhas da agenda | 192 |
| Nomes distintos | 191 |
| Datas de nascimento atípicas | 19 |
| Datas de nascimento em falta | 2 |
| Cultos com lançamento | 35 |
| Domingos sem lançamento | 17 |
| Presenças no histórico | 2.441 |
| Cultos de agosto | 5 |
| Adultos sem voluntários em agosto | 214 |
| Voluntários em agosto | 79 |
| Crianças em agosto | 24 |
| Visitantes em agosto | 16 |
| Presenças em agosto | 333 |
| Média por culto em agosto | 66,6 |

A reconciliação lê as linhas dos cultos. O resumo filtrado da planilha mostra 21 visitantes, pelo que o valor de agosto foi recalculado. O primeiro domingo contém 59 adultos sem voluntários, 19 voluntários, 2 crianças no auditório, 11 nas salas e 11 visitantes. O total é 102.

Os testes locais verificam que o mesmo ficheiro confirmado mantém o mesmo lote e as mesmas referências de linha. Nenhum nome da coluna de visitantes entra nas fichas. Os números acima são contagens de leitura e revisão, sem migração para uma base de produção.

## Matriz de verificação

| Percurso | Verificação |
| --- | --- |
| Frequência | Total de 102, aprovação por perfil, duplicação de pedidos e independência dos acolhimentos. |
| Eventos | Participantes de eventos e batismos separados dos totais de culto. Aprovação antes de contabilizar. |
| Fechos | Bloqueio, reabertura fundamentada, duas versões com totais distintos e PDF anterior preservado byte a byte. |
| Contactos | Homónimos independentes, relação nos dois sentidos, arquivo, reativação e eliminação sem apagar familiares ou versões. |
| Avisos | Casal deduplicado, 09h00 nas mudanças de hora de Lisboa e distinção entre falha SMTP temporária e entrega incerta. |
| Migração | Validação estrutural, reconciliação dos dois modelos e repetição sem duplicação. |
| Navegador | Entrada, ecrã de 360 px, aprovação no computador, API direta, PDF, restrições dos quatro perfis e desativação da sessão. |
| Implantação | Validaram-se o build, as imagens, o arranque local com Compose, a cópia encriptada e o restauro isolado. O restauro preservou uma versão mensal de 102 presenças, reaplicou uma eliminação e uma suspensão, limpou a sessão anterior e conservou o estado do aviso enviado. |

Na homologação, registe o nome de quem validou, a data, a versão da aplicação, o resultado e as decisões pendentes. A secretaria confere um domingo e um fecho. A administração valida as permissões e o contacto de contingência. A operação mede o restauro numa base isolada e confirma o procedimento de reversão.
