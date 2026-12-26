# Face Joy Agenda

Aplicativo (PWA) de agenda de eventos com cadastro de clientes, colaboradores e produtos. Funciona no celular e no computador, pode ser instalado e abre sem internet. Não precisa de servidor nem de instalação de pacotes.

## Publicar no GitHub Pages

1. Crie um repositório no GitHub, por exemplo `face-joy-agenda`. No plano gratuito ele precisa ser público.
2. Clique em **Add file > Upload files** e envie todos os arquivos desta pasta. O `index.html` deve ficar na raiz do repositório.
3. Abra **Settings > Pages**. Em **Source**, escolha **Deploy from a branch**, depois a branch `main` e a pasta `/ (root)`. Salve.
4. Em alguns minutos o endereço `https://SEU-USUARIO.github.io/face-joy-agenda/` estará no ar.

## Regras da agenda

- Cada evento tem um cliente, um serviço, um colaborador, uma data e um horário.
- A mesma data aceita vários eventos, inclusive no mesmo horário, desde que os colaboradores sejam diferentes.
- O app não salva dois eventos do mesmo colaborador em horários que se cruzam. Um evento pode começar exatamente quando o outro termina.
- Se o término for menor que o início (22:00 às 01:00), o evento termina no dia seguinte.
- Eventos cancelados liberam o horário do colaborador.
- Uma festa com vários serviços é cadastrada como um evento por serviço. O botão **Salvar e incluir outro** repete cliente, data, horário e local.

## Perfis de acesso

- **Administrador:** vê e altera tudo, inclusive o financeiro. A senha é criada na primeira abertura. Guarde o código de recuperação mostrado nessa hora.
- **Colaborador:** vê somente a agenda dos próprios eventos (cliente, serviço, data, horário, local, situação e observações), sem valores nem telefone do cliente e sem poder alterar. A senha dele é definida pelo administrador no cadastro da Equipe.
- Use **Sair** antes de entregar o aparelho a outra pessoa.
- **Limite:** os dados ficam no navegador do aparelho. O perfil separa as telas, mas não impede o acesso de alguém com conhecimento técnico, e o colaborador não vê a agenda no celular dele. As duas coisas exigem um banco de dados online com login.

## Financeiro

- Despesas com categoria, vencimento e situação (a pagar, paga ou atrasada). Uma despesa fixa pode ser repetida por até 24 meses.
- Resultado do mês = valor dos eventos realizados no mês menos as despesas que vencem no mês, pagas ou não.

## Eventos realizados e leads

- Quando o horário de término passa, o evento agendado vira **Concluído** sozinho e fica no **Histórico** do cliente. Se ele não aconteceu, mude a situação para **Cancelado**.
- Dez meses depois do evento, ou seja, dois meses antes de completar um ano, o cliente aparece na tela **Leads**. O app avisa ao abrir (uma vez por dia) e mostra um contador no menu enquanto houver leads novos.
- Vários serviços na mesma data contam como um lead só.
- Se o cliente já tem outro evento marcado perto do aniversário, o app não avisa.
- O aviso aparece com o app aberto. Notificação com o app fechado exige um servidor.
- Para mudar a antecedência, altere `MESES_PARA_AVISAR` em `regras.js`.

## Atualizar o app

Envie os arquivos novos para o mesmo repositório, por cima dos antigos. Os dados cadastrados continuam no aparelho.

## Onde ficam os dados

Os dados ficam no navegador de cada aparelho. Eles **não** vão para o GitHub e **não** são compartilhados entre aparelhos. Use a tela **Backup** para baixar uma cópia ou levar os dados para outro aparelho.

Não envie o arquivo de backup para o repositório: ele contém os dados dos seus clientes.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `index.html`, `style.css` | Estrutura e aparência |
| `app.js` | Telas, formulários e gravação |
| `regras.js` | Regras da agenda e produtos iniciais |
| `sw.js`, `manifest.webmanifest` | Instalação e uso sem internet |
| `logo.png`, `icon-*.png` | Logotipo e ícones do app |
