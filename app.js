'use strict';
const R = window.Regras;
const CHAVE = 'luma-agenda-v1'; // não mude: é onde os dados já cadastrados estão guardados
const $ = (s, el = document) => el.querySelector(s);
const tela = $('#tela');

/* ---------- utilidades ---------- */
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoje = () => isoLocal(new Date());
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const dinheiro = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const semAcento = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
const achar = (lista, id) => db[lista].find((x) => x.id === id);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const NOME_STATUS = { agendado: 'Agendado', concluido: 'Concluído', cancelado: 'Cancelado' };

let tempoAviso;
function avisar(texto) {
  $('#aviso').textContent = texto;
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => { $('#aviso').textContent = ''; }, 4000);
}

function linkWhats(tel) {
  let n = String(tel || '').replace(/\D/g, '');
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return n.length >= 12 ? `https://wa.me/${n}` : '';
}

/* ---------- dados (ficam neste aparelho) ---------- */
function carregar() {
  const bruto = localStorage.getItem(CHAVE);
  if (!bruto) return R.bancoInicial();
  try {
    const b = JSON.parse(bruto);
    if (['clientes', 'colaboradores', 'produtos', 'eventos'].every((l) => Array.isArray(b[l]))) { b.leads ||= []; b.despesas ||= []; b.acesso ||= null; return b; }
  } catch { /* tratado abaixo */ }
  localStorage.setItem(CHAVE + '-danificado', bruto); // guarda uma cópia antes de recomeçar
  return R.bancoInicial();
}

const horaAgora = () => new Date().toTimeString().slice(0, 5);
let db = carregar();

// Relê antes de gravar, para não perder o que foi salvo em outra aba.
// "mudar" devolve uma mensagem de erro para desistir, ou nada para gravar.
function gravar(mudar, sistema = false) {
  if (!sistema && !ehAdmin()) return 'Só o administrador pode alterar os dados.';
  const atual = carregar();
  const erro = mudar(atual);
  if (erro) return erro;
  R.concluirPassados(atual, hoje(), horaAgora());
  try {
    localStorage.setItem(CHAVE, JSON.stringify(atual));
  } catch {
    return 'Não foi possível salvar: o navegador está sem espaço ou bloqueou o armazenamento.';
  }
  db = atual;
  navigator.storage?.persist?.();
  return '';
}

function guardarItem(banco, lista, item) {
  const i = banco[lista].findIndex((x) => x.id === item.id);
  if (i < 0) banco[lista].push(item); else banco[lista][i] = item;
}

/* ---------- acesso ---------- */
// Separa as telas por perfil neste aparelho. Não é proteção contra quem tem conhecimento técnico:
// os dados ficam no navegador. Proteção de verdade exige banco de dados online com login.
const CHAVE_SESSAO = CHAVE + '-sessao';
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function embaralhar(senha, sal) {
  const te = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', te.encode(senha), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(sal), iterations: 150000 }, k, 256));
}
async function criarSenha(senha) {
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { sal, hash: await embaralhar(senha, sal) };
}
const confere = async (senha, guardada) => !!guardada && (await embaralhar(senha, guardada.sal)) === guardada.hash;
const limparCodigo = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
function novoCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(12))].map((n) => letras[n % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
}

// Devolve { tipo: 'admin' } ou { tipo: 'colab', id }, ou null se ninguém entrou.
function sessao() {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(CHAVE_SESSAO)); } catch { /* sem sessão */ }
  if (!s || !db.acesso) return null;
  if (s.tipo === 'admin') return s;
  const c = achar('colaboradores', s.id);
  return c && c.ativo !== false && c.acesso ? s : null;
}
const ehAdmin = () => sessao()?.tipo === 'admin';

function entrar(s) {
  sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(s));
  Object.assign(ui, { mes: hoje().slice(0, 7), dia: hoje(), colab: '', busca: { clientes: '', colaboradores: '', produtos: '' }, mesFin: hoje().slice(0, 7), filtroFin: '' });
  if (location.hash && location.hash !== '#agenda') location.hash = 'agenda';
  desenhar(); scrollTo(0, 0);
  verificar();
}
function sair() {
  $('#aviso').textContent = '';
  sessionStorage.removeItem(CHAVE_SESSAO);
  desenhar(); scrollTo(0, 0);
}

const campoSenha = (rotulo, nome, novo) =>
  `<div class="campo"><label for="c-${nome}">${rotulo}</label><input id="c-${nome}" name="${nome}" type="password" autocomplete="${novo ? 'new-password' : 'current-password'}"></div>`;
function conferirNova(f) {
  const s = f.elements.nova.value;
  if (s.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.';
  return s === f.elements.repetir.value ? '' : 'As duas senhas não são iguais.';
}
async function definirSenhaAdmin(senha) {
  const codigo = novoCodigo();
  const acesso = { ...(await criarSenha(senha)), recuperar: await criarSenha(limparCodigo(codigo)) };
  const msg = gravar((b) => { b.acesso = acesso; }, true);
  return { msg, codigo };
}
function mostrarCodigo(codigo) {
  janela({
    titulo: 'Anote o código de recuperação', textoSalvar: null,
    corpo: `<p>Se você esquecer a senha do administrador, só este código libera o acesso. Guarde fora deste aparelho. Ele não será mostrado de novo.</p><p class="codigo">${codigo}</p>`,
  });
}

function telaPrimeiroAcesso() {
  tela.innerHTML = `<form class="entrada" id="f-primeiro" novalidate>
    <h1>Crie a senha do administrador</h1>
    <p>O administrador vê tudo, inclusive o financeiro. Depois, no cadastro da Equipe, você cria uma senha para cada colaborador ver a própria agenda.</p>
    ${campoSenha('Senha (mínimo 6 caracteres)', 'nova', true)}${campoSenha('Repita a senha', 'repetir', true)}
    <p class="erro" role="alert" hidden></p><button class="btn principal">Criar senha e entrar</button></form>`;
}
function telaEntrar() {
  const cs = db.colaboradores.filter((c) => c.ativo !== false && c.acesso).sort(porNome);
  tela.innerHTML = `<form class="entrada" id="f-entrar" novalidate>
    <h1>Entrar</h1>
    <div class="campo"><label for="c-quem">Quem está entrando?</label><select id="c-quem" name="quem"><option value="">Administrador</option>${cs.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></div>
    ${campoSenha('Senha', 'senha')}
    <p class="erro" role="alert" hidden></p><button class="btn principal">Entrar</button>
    <button type="button" class="btn" data-acao="esqueci">Esqueci a senha</button></form>`;
}
function formEsqueci() {
  janela({
    titulo: 'Recuperar acesso', textoSalvar: 'Trocar senha',
    corpo: `<p>Colaborador: peça ao administrador para definir uma nova senha na Equipe.</p><p>Administrador: use o código de recuperação que você anotou.</p>
      ${campo('Código de recuperação', 'codigo', '', 'autocapitalize="characters"')}${campoSenha('Nova senha do administrador', 'nova', true)}${campoSenha('Repita a nova senha', 'repetir', true)}`,
    aoSalvar: async (f) => {
      if (!(await confere(limparCodigo(valor(f, 'codigo')), db.acesso.recuperar))) return 'Código de recuperação incorreto.';
      const erro = conferirNova(f);
      if (erro) return erro;
      const { msg, codigo } = await definirSenhaAdmin(f.elements.nova.value);
      if (msg) return msg;
      entrar({ tipo: 'admin' });
      mostrarCodigo(codigo);
    },
  });
}
function formTrocarSenha() {
  janela({
    titulo: 'Trocar senha do administrador',
    corpo: campoSenha('Senha atual', 'atual') + campoSenha('Nova senha', 'nova', true) + campoSenha('Repita a nova senha', 'repetir', true),
    aoSalvar: async (f) => {
      if (!(await confere(f.elements.atual.value, db.acesso))) return 'A senha atual está incorreta.';
      const erro = conferirNova(f);
      if (erro) return erro;
      const { msg, codigo } = await definirSenhaAdmin(f.elements.nova.value);
      if (msg) return msg;
      mostrarCodigo(codigo);
    },
  });
}

/* ---------- navegação ---------- */
const ui = { mes: hoje().slice(0, 7), dia: hoje(), colab: '', busca: { clientes: '', colaboradores: '', produtos: '' }, mesFin: hoje().slice(0, 7), filtroFin: '' };
const TELAS = { agenda: telaAgenda, leads: telaLeads, financeiro: telaFinanceiro, mais: telaMais, clientes: () => telaCadastro('clientes'), colaboradores: () => telaCadastro('colaboradores'), produtos: () => telaCadastro('produtos'), dados: telaDados };
const abaAtual = () => (ehAdmin() && TELAS[location.hash.slice(1)] ? location.hash.slice(1) : 'agenda');

function desenhar() {
  const s = sessao();
  document.body.dataset.perfil = s ? s.tipo : 'fora';
  if (!db.acesso) return telaPrimeiroAcesso();
  if (!s) return telaEntrar();
  if (s.tipo === 'colab') ui.colab = s.id; // o colaborador só enxerga os próprios eventos
  const aba = abaAtual();
  document.querySelectorAll('.menu a').forEach((a) => {
    if (a.hash === '#' + aba || (a.hash === '#mais' && ['colaboradores', 'produtos', 'dados'].includes(aba))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const n = leadsNovos().length;
  $('#contador').textContent = n;
  $('#contador').hidden = !n;
  $('#contador').setAttribute('aria-label', plural(n, 'novo', 'novos'));
  TELAS[aba]();
}

/* ---------- agenda ---------- */
function eventosDoDia(data) {
  return db.eventos
    .filter((e) => e.data === data && (!ui.colab || e.colaboradorId === ui.colab))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}

function telaAgenda() {
  const adm = ehAdmin();
  if (ui.colab && !achar('colaboradores', ui.colab)) ui.colab = '';
  const [ano, mes] = ui.mes.split('-').map(Number);
  const titulo = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const antes = new Date(ano, mes - 1, 1).getDay();
  const celulas = Math.ceil((antes + new Date(ano, mes, 0).getDate()) / 7) * 7;
  let dias = '';
  for (let i = 0; i < celulas; i++) {
    const d = new Date(ano, mes - 1, 1 - antes + i);
    const iso = isoLocal(d);
    const evs = eventosDoDia(iso).filter((e) => e.status !== 'cancelado');
    const cor = (e) => esc(achar('produtos', e.produtoId)?.cor);
    const visiveis = evs.slice(0, evs.length > 3 ? 2 : 3);
    dias += `<button class="dia${d.getMonth() !== mes - 1 ? ' fora' : ''}${iso === hoje() ? ' hoje' : ''}" data-dia="${iso}"
      aria-pressed="${iso === ui.dia}" aria-label="${esc(d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }))}, ${plural(evs.length, 'evento', 'eventos')}">
      <span class="n">${d.getDate()}</span>
      <span class="marcas">${evs.slice(0, 6).map((e) => `<i style="--cor:${cor(e)}"></i>`).join('')}</span>
      <span class="fichas">${visiveis.map((e) => `<span style="--cor:${cor(e)}"><b>${e.inicio} ${esc(achar('clientes', e.clienteId)?.nome)}</b><em>${esc(achar('produtos', e.produtoId)?.nome)}</em></span>`).join('')}${evs.length > visiveis.length ? `<span class="mais">+ ${evs.length - visiveis.length} eventos</span>` : ''}</span>
    </button>`;
  }

  tela.innerHTML = `
    <div class="topo"><h1>${adm ? 'Agenda' : 'Minha agenda'}</h1>${adm ? '<button class="btn principal" data-acao="novo-evento">Novo evento</button>' : ''}</div>
    ${adm && leadsNovos().length ? `<a class="faixa" href="#leads"><b>${plural(leadsNovos().length, 'cliente completa', 'clientes completam')} um ano de evento em breve.</b> Ver leads</a>` : ''}
    <div class="agenda">
      <section aria-label="Calendário">
        <div class="barra-mes">
          <h2>${esc(titulo)}</h2>
          <button class="btn" data-acao="hoje">Hoje</button>
          <button class="btn icone" data-mes="-1" aria-label="Mês anterior">‹</button>
          <button class="btn icone" data-mes="1" aria-label="Próximo mês">›</button>
        </div>
        <div class="semana" aria-hidden="true">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((s) => `<span>${s}</span>`).join('')}</div>
        <div class="dias">${dias}</div>
        ${adm && db.colaboradores.length ? `<div class="campo filtro"><label for="filtro">Mostrar agenda de</label>
          <select id="filtro"><option value="">Toda a equipe</option>${[...db.colaboradores].sort(porNome).map((c) => `<option value="${esc(c.id)}"${c.id === ui.colab ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></div>` : ''}
      </section>
      <section class="painel" aria-label="Eventos do dia">${painelDia()}</section>
    </div>`;
}

function painelDia() {
  const evs = eventosDoDia(ui.dia);
  const ativos = evs.filter((e) => e.status !== 'cancelado').length;
  const titulo = deIso(ui.dia).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const itens = evs.map((e) => {
    const cli = achar('clientes', e.clienteId), prod = achar('produtos', e.produtoId), col = achar('colaboradores', e.colaboradorId);
    return `<li><button class="evento ${esc(e.status)}" data-evento="${esc(e.id)}">
      <span class="hora">${e.inicio}<small>até ${e.fim}${R.viraDia(e) ? ' (dia seguinte)' : ''}</small></span>
      <span><span class="cliente">${esc(cli?.nome)}</span>
        <span class="servico" style="--cor:${esc(prod?.cor)}">${esc(prod?.nome)}</span>
        <span class="linha">Com ${esc(col?.nome)}</span>
        ${e.local ? `<span class="linha">${esc(e.local)}</span>` : ''}
        ${e.status !== 'agendado' ? `<span class="selo">${NOME_STATUS[e.status]}</span>` : ''}</span>
    </button></li>`;
  }).join('');
  return `<h2>${esc(titulo)}</h2>
    <p class="resumo">${plural(ativos, 'evento', 'eventos')}${ui.colab ? ' de ' + esc(achar('colaboradores', ui.colab).nome) : ''}</p>
    ${evs.length ? `<ul class="lista">${itens}</ul>` : `<div class="vazio"><p>Nenhum evento nesta data.</p>${ehAdmin() ? '<button class="btn" data-acao="novo-evento">Agendar evento</button>' : ''}</div>`}`;
}

// O colaborador vê o necessário para trabalhar, sem valores nem contatos do cliente.
function detalheEvento(id) {
  const e = achar('eventos', id);
  if (!e || e.colaboradorId !== sessao()?.id) return;
  const linha = (n, v) => (v ? `<li><b>${n}</b> ${esc(v)}</li>` : '');
  janela({
    titulo: achar('produtos', e.produtoId)?.nome || 'Evento', textoSalvar: null,
    corpo: `<ul class="linhas">${linha('Cliente:', achar('clientes', e.clienteId)?.nome)}${linha('Data:', dataBr(e.data))}${linha('Horário:', `${e.inicio} às ${e.fim}${R.viraDia(e) ? ' (dia seguinte)' : ''}`)}${linha('Local:', e.local)}${linha('Situação:', NOME_STATUS[e.status])}${linha('Observações:', e.obs)}</ul>`,
  });
}

/* ---------- financeiro ---------- */
const mesPorExtenso = (m) => { const [a, n] = m.split('-').map(Number); return new Date(a, n - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };

function telaFinanceiro() {
  const r = R.resumoMes(db, ui.mesFin);
  const atrasada = (d) => !d.pago && d.data < hoje();
  const lista = r.despesas.filter((d) => !ui.filtroFin || (ui.filtroFin === 'pagas') === d.pago).sort((a, b) => a.data.localeCompare(b.data));
  const total = (nome, v, extra = '') => `<div class="total ${extra}"><span>${nome}</span><b>${dinheiro(v)}</b></div>`;
  tela.innerHTML = `<div class="topo"><h1>Financeiro</h1><button class="btn principal" data-acao="nova-despesa">Nova despesa</button></div>
    <div class="barra-mes"><h2>${esc(mesPorExtenso(ui.mesFin))}</h2>
      <button class="btn icone" data-mes-fin="-1" aria-label="Mês anterior">‹</button><button class="btn icone" data-mes-fin="1" aria-label="Próximo mês">›</button></div>
    <div class="totais">${total('Eventos realizados', r.eventos)}${total('Despesas', r.total)}${total('Resultado', r.resultado, r.resultado < 0 ? 'negativo' : '')}${total('Ainda a pagar', r.aPagar)}</div>
    ${r.semValor ? `<p class="nota">${plural(r.semValor, 'evento realizado está', 'eventos realizados estão')} sem valor e não ${r.semValor === 1 ? 'entra' : 'entram'} no resultado. Informe o valor na agenda.</p>` : ''}
    <div class="financas">
      <section><div class="barra-mes"><h2>Despesas</h2>
        <select id="filtro-fin" aria-label="Mostrar despesas"><option value="">Todas</option><option value="abertas"${ui.filtroFin === 'abertas' ? ' selected' : ''}>A pagar</option><option value="pagas"${ui.filtroFin === 'pagas' ? ' selected' : ''}>Pagas</option></select></div>
        ${lista.length ? `<ul class="lista">${lista.map((d) => `<li class="despesa">
          <div><b>${esc(d.descricao)}</b><span>${esc(d.categoria)}, vence em ${dataBr(d.data)}</span></div>
          <div class="preco"><b>${dinheiro(d.valor)}</b><span class="selo${atrasada(d) ? ' atrasada' : ''}">${d.pago ? 'Paga' : atrasada(d) ? 'Atrasada' : 'A pagar'}</span></div>
          <div class="acoes"><button class="btn" data-pagar="${esc(d.id)}" aria-label="${d.pago ? 'Desfazer pagamento' : 'Marcar como paga'}: ${esc(d.descricao)}">${d.pago ? 'Desfazer pagamento' : 'Marcar como paga'}</button><button class="btn" data-despesa="${esc(d.id)}" aria-label="Editar ${esc(d.descricao)}">Editar</button></div></li>`).join('')}</ul>`
    : `<div class="vazio"><p>${r.despesas.length ? 'Nenhuma despesa neste filtro.' : 'Nenhuma despesa neste mês.'}</p></div>`}</section>
      ${r.porCategoria.length ? `<section><h2>Por categoria</h2><ul class="linhas valores">${r.porCategoria.map((c) => `<li><span>${esc(c.nome)}</span><b>${dinheiro(c.total)}</b></li>`).join('')}</ul></section>` : ''}
    </div>`;
}

function formDespesa(id) {
  const d = achar('despesas', id) || { data: ui.mesFin === hoje().slice(0, 7) ? hoje() : ui.mesFin + '-01', categoria: 'Material', pago: false };
  janela({
    titulo: id ? 'Editar despesa' : 'Nova despesa',
    corpo: campo('Descrição', 'descricao', d.descricao, 'autofocus maxlength="120" placeholder="Ex.: tintas para pintura facial"')
      + `<div class="par">${campo('Valor (R$)', 'valor', emCampo(d.valor), 'inputmode="decimal" placeholder="0,00"')}${campo('Vencimento', 'data', d.data, 'type="date"')}</div>
      <div class="campo"><label for="c-categoria">Categoria</label><select id="c-categoria" name="categoria">${R.CATEGORIAS.map((c) => `<option${c === d.categoria ? ' selected' : ''}>${c}</option>`).join('')}</select></div>`
      + (id ? '' : campo('Repetir por quantos meses (1 = só este)', 'meses', 1, 'type="number" min="1" max="24"'))
      + `<label class="check"><input type="checkbox" name="pago"${d.pago ? ' checked' : ''}> Já foi paga</label>` + area('Observações', 'obs', d.obs),
    aoSalvar: (f) => {
      const nova = { id: id || novoId(), descricao: valor(f, 'descricao'), valor: numero(f, 'valor'), data: valor(f, 'data'), categoria: valor(f, 'categoria'), pago: f.elements.pago.checked, obs: valor(f, 'obs') };
      const erro = R.validarDespesa(nova);
      if (erro) return erro;
      const meses = id ? 1 : Number(valor(f, 'meses'));
      if (!Number.isInteger(meses) || meses < 1 || meses > 24) return 'A repetição deve ficar entre 1 e 24 meses.';
      const msg = gravar((b) => {
        guardarItem(b, 'despesas', nova);
        for (let i = 1; i < meses; i++) b.despesas.push({ ...nova, id: novoId(), data: R.somarMeses(nova.data, i), pago: false });
      });
      if (msg) return msg;
      ui.mesFin = nova.data.slice(0, 7); ui.filtroFin = '';
      desenhar(); avisar(meses > 1 ? `Despesa salva em ${meses} meses.` : 'Despesa salva.');
    },
    aoExcluir: id && (() => {
      if (!confirm(`Excluir a despesa ${d.descricao}? Isso não pode ser desfeito.`)) return null;
      const msg = gravar((b) => { b.despesas = b.despesas.filter((x) => x.id !== id); });
      if (msg) return msg;
      desenhar(); avisar('Despesa excluída.');
    }),
  });
}

function telaMais() {
  tela.innerHTML = `<div class="topo"><h1>Mais</h1></div><div class="atalhos">
    <a class="btn" href="#colaboradores">Equipe</a><a class="btn" href="#produtos">Produtos</a><a class="btn" href="#dados">Backup e senha</a><button class="btn" data-acao="sair">Sair</button></div>`;
}

/* ---------- leads: clientes perto de completar um ano do evento ---------- */
const leads = () => R.listarLeads(db, hoje());
const leadsNovos = () => leads().filter((l) => l.situacao === 'novo');
const dataBr = (s) => s.split('-').reverse().join('/');
const servicosDe = (l) => [...new Set(l.eventos.map((e) => achar('produtos', e.produtoId)?.nome).filter(Boolean))].join(', ');

function prazo(l) {
  const dias = Math.round((Date.parse(l.aniversario) - Date.parse(hoje())) / 86400000);
  if (dias === 0) return 'Completa um ano hoje';
  return dias > 0 ? `Completa um ano em ${dataBr(l.aniversario)} (${dias === 1 ? 'falta 1 dia' : `faltam ${dias} dias`})` : `Completou um ano em ${dataBr(l.aniversario)}`;
}

function cartaoLead(l) {
  const c = achar('clientes', l.clienteId);
  const texto = `Olá, ${c?.nome.split(' ')[0]}! Em ${dataBr(l.data)} estivemos no seu evento (${servicosDe(l)}). Já está quase completando um ano! Vamos reservar a próxima data?`;
  const w = linkWhats(c?.telefone);
  const id = esc(l.id);
  const botao = (st, nome) => `<button class="btn" data-lead="${id}" data-st="${st}">${nome}</button>`;
  return `<li class="cartao"><h2>${esc(c?.nome)}</h2>
    <p class="prazo">${prazo(l)}</p>
    <p>Evento em ${dataBr(l.data)}: ${esc(servicosDe(l))}</p>
    ${c?.telefone ? `<p>${esc(c.telefone)}</p>` : ''}
    <div class="acoes">
      ${l.situacao === 'perdido' ? botao('novo', 'Reabrir') : `
        ${w ? `<a class="btn principal" href="${esc(w + '?text=' + encodeURIComponent(texto))}" target="_blank" rel="noopener">WhatsApp</a>` : `<button class="btn" data-editar="clientes" data-id="${esc(l.clienteId)}">${c?.telefone ? 'Corrigir' : 'Incluir'} telefone</button>`}
        <button class="btn" data-lead-agendar="${id}">Agendar</button>
        ${l.situacao === 'novo' ? botao('contatado', 'Já contatei') : botao('novo', 'Voltar para novos')}
        ${botao('perdido', 'Sem interesse')}`}
    </div></li>`;
}

function telaLeads() {
  const todos = leads();
  const de = (s) => todos.filter((l) => l.situacao === s);
  const linhas = (ls, txt) => `<ul class="linhas">${ls.map((l) => `<li><b>${esc(achar('clientes', l.clienteId)?.nome)}</b> ${txt(l)}</li>`).join('')}</ul>`;
  const cartoes = (ls) => `<ul class="lista cadastros">${ls.map(cartaoLead).join('')}</ul>`;
  const novos = de('novo'), contatados = de('contatado'), perdidos = de('perdido'), reservados = de('reservado'), aguardando = de('aguardando');
  tela.innerHTML = `<div class="topo"><h1>Leads</h1></div>
    <section class="grupo"><h2>Novos (${novos.length})</h2>
      ${novos.length ? cartoes(novos) : '<div class="vazio"><p>Nenhum lead novo. O cliente aparece aqui quando faltam dois meses para o evento dele completar um ano.</p></div>'}</section>
    ${contatados.length ? `<section class="grupo"><h2>Em contato (${contatados.length})</h2>${cartoes(contatados)}</section>` : ''}
    ${aguardando.length ? `<details class="grupo"><summary>Próximos avisos (${aguardando.length})</summary>${linhas(aguardando, (l) => `aviso em ${dataBr(l.aviso)}, evento de ${dataBr(l.data)}`)}</details>` : ''}
    ${reservados.length ? `<details class="grupo"><summary>Já reservaram de novo (${reservados.length})</summary>${linhas(reservados, (l) => `evento de ${dataBr(l.data)}`)}</details>` : ''}
    ${perdidos.length ? `<details class="grupo"><summary>Sem interesse (${perdidos.length})</summary>${cartoes(perdidos)}</details>` : ''}`;
}

function marcarLead(id, status) {
  const msg = gravar((b) => {
    b.leads = b.leads.filter((x) => x.id !== id);
    if (status !== 'novo') b.leads.push({ id, status });
  });
  if (msg) return alert(msg);
  desenhar();
  avisar({ novo: 'Lead de volta aos novos.', contatado: 'Lead movido para Em contato.', perdido: 'Lead marcado como sem interesse.' }[status]);
}

function agendarLead(id) {
  const l = leads().find((x) => x.id === id);
  if (!l) return;
  const e = l.eventos[0];
  formEvento(null, { clienteId: l.clienteId, data: l.aniversario > hoje() ? l.aniversario : hoje(), inicio: e.inicio, fim: e.fim, local: e.local, produtoId: l.eventos.length === 1 && achar('produtos', e.produtoId)?.ativo ? e.produtoId : '' });
}

// Conclui eventos que já terminaram e avisa na tela sobre leads novos, uma vez por dia.
const CHAVE_AVISO = CHAVE + '-ultimo-aviso';
let diaVisto = hoje();
function verificar() {
  if (!sessao()) return;
  if (R.concluirPassados(carregar(), hoje(), horaAgora())) { gravar(() => '', true); desenhar(); }
  if (diaVisto !== hoje()) { diaVisto = hoje(); desenhar(); }
  if (!ehAdmin()) return;
  const novos = leadsNovos();
  if (!novos.length || document.hidden || $('dialog') || localStorage.getItem(CHAVE_AVISO) === hoje()) return;
  try { localStorage.setItem(CHAVE_AVISO, hoje()); } catch { /* sem espaço: avisa de novo na próxima */ }
  const { d } = janela({
    titulo: novos.length === 1 ? 'Você tem um lead novo' : `Você tem ${novos.length} leads novos`,
    corpo: `<p>O evento destes clientes está perto de completar um ano. É uma boa hora para oferecer a próxima data.</p>
      <ul class="linhas">${novos.slice(0, 5).map((l) => `<li><b>${esc(achar('clientes', l.clienteId)?.nome)}</b> ${prazo(l)}</li>`).join('')}</ul>
      ${novos.length > 5 ? `<p>E mais ${novos.length - 5}.</p>` : ''}`,
    extra: '<button type="button" class="btn" data-depois>Depois</button>',
    textoSalvar: 'Ver leads',
    aoSalvar: () => { location.hash = 'leads'; },
  });
  $('[data-depois]', d).onclick = () => d.close();
}

function historico(id) {
  const evs = db.eventos.filter((e) => e.clienteId === id && e.status === 'concluido').sort((a, b) => b.data.localeCompare(a.data) || a.inicio.localeCompare(b.inicio));
  janela({
    titulo: `Eventos realizados: ${achar('clientes', id).nome}`,
    textoSalvar: null,
    corpo: evs.length ? `<ul class="linhas">${evs.map((e) => `<li><b>${dataBr(e.data)}</b> ${esc(achar('produtos', e.produtoId)?.nome)}, com ${esc(achar('colaboradores', e.colaboradorId)?.nome)}${e.valor == null ? '' : `, ${dinheiro(e.valor)}`}</li>`).join('')}</ul>`
      : '<p>Nenhum evento realizado ainda. O evento entra aqui sozinho quando o horário de término passa.</p>',
  });
}

/* ---------- cadastros ---------- */
const CADASTROS = {
  clientes: {
    titulo: 'Clientes', novo: 'Novo cliente', campoEvento: 'clienteId', abrir: formCliente,
    vazio: 'Nenhum cliente cadastrado ainda.',
    cartao: (c) => `${c.telefone ? `<p>${esc(c.telefone)}</p>` : ''}${c.email ? `<p>${esc(c.email)}</p>` : ''}${c.endereco ? `<p>${esc(c.endereco)}</p>` : ''}<p>${plural(db.eventos.filter((e) => e.clienteId === c.id && e.status !== 'cancelado').length, 'evento', 'eventos')}</p>`,
  },
  colaboradores: {
    titulo: 'Equipe', novo: 'Novo colaborador', campoEvento: 'colaboradorId', abrir: formColaborador,
    vazio: 'Cadastre quem realiza os eventos. Cada evento precisa de um colaborador.',
    cartao: (c) => {
      const nomes = c.produtos.map((id) => achar('produtos', id)?.nome).filter(Boolean);
      return `<p>${nomes.length ? esc(nomes.join(', ')) : 'Todos os serviços'}</p>${c.telefone ? `<p>${esc(c.telefone)}</p>` : ''}<p>${c.acesso ? 'Acessa a própria agenda' : 'Sem senha de acesso'}</p>`;
    },
  },
  produtos: {
    titulo: 'Produtos', novo: 'Novo produto', campoEvento: 'produtoId', abrir: formProduto,
    vazio: 'Nenhum produto cadastrado.',
    cartao: (p) => `<p>${p.preco == null ? 'Preço não informado' : dinheiro(p.preco)}, ${p.duracao} min</p>${p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}`,
  },
};

function telaCadastro(lista) {
  const cfg = CADASTROS[lista];
  tela.innerHTML = `<div class="topo"><h1>${cfg.titulo}</h1><button class="btn principal" data-novo="${lista}">${cfg.novo}</button></div>
    ${db[lista].length ? `<input class="busca" type="search" id="busca" data-lista="${lista}" placeholder="Buscar por nome ou telefone" aria-label="Buscar" value="${esc(ui.busca[lista])}">` : ''}
    <div id="resultado"></div>`;
  listarCadastro(lista);
}

function listarCadastro(lista) {
  const cfg = CADASTROS[lista];
  const q = semAcento(ui.busca[lista].trim());
  const num = q.replace(/\D/g, '');
  const itens = db[lista]
    .filter((x) => !q || semAcento(x.nome).includes(q) || (num && String(x.telefone || '').replace(/\D/g, '').includes(num)))
    .sort(porNome);
  $('#resultado').innerHTML = itens.length ? `<ul class="lista cadastros">${itens.map((x) => {
    const w = linkWhats(x.telefone);
    return `<li class="cartao"><h2${x.cor ? ` class="servico" style="--cor:${esc(x.cor)}"` : ''}>${esc(x.nome)}</h2>
      ${cfg.cartao(x)}${x.ativo === false ? '<p><span class="selo">Inativo</span></p>' : ''}
      <div class="acoes"><button class="btn" data-editar="${lista}" data-id="${esc(x.id)}" aria-label="Editar ${esc(x.nome)}">Editar</button>
      ${w ? `<a class="btn" href="${w}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      ${lista === 'clientes' ? `<button class="btn" data-agendar="${esc(x.id)}">Agendar</button><button class="btn" data-historico="${esc(x.id)}">Histórico</button>` : ''}</div></li>`;
  }).join('')}</ul>` : `<div class="vazio"><p>${q ? 'Nada encontrado para essa busca.' : cfg.vazio}</p></div>`;
}

/* ---------- janelas de formulário ---------- */
// aoSalvar(form, botao) devolve uma mensagem de erro, ou nada para fechar.
function janela({ titulo, corpo, aoSalvar, aoExcluir, extra = '', textoSalvar = 'Salvar' }) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-label', titulo);
  d.innerHTML = `<form novalidate autocomplete="off">
    <header><h2>${esc(titulo)}</h2><button type="button" class="btn icone" data-fechar aria-label="Fechar">×</button></header>
    ${corpo}
    <footer><p class="erro" role="alert" hidden></p>${aoExcluir ? '<button type="button" class="btn perigo" data-excluir>Excluir</button>' : ''}${extra}${textoSalvar ? `<button class="btn principal" value="salvar">${textoSalvar}</button>` : '<button type="button" class="btn principal" data-ok>Fechar</button>'}</footer></form>`;
  // Janelas podem se empilhar: ids próprios evitam que um rótulo aponte para o campo da outra.
  const suf = '-' + novoId();
  d.querySelectorAll('[id^="c-"]').forEach((x) => { x.id += suf; });
  d.querySelectorAll('label[for]').forEach((x) => { x.htmlFor += suf; });
  document.body.append(d);
  const erro = $('.erro', d);
  const mostrarErro = (msg) => { erro.textContent = msg || ''; erro.hidden = !msg; };
  let alterado = false, ocupado = false;
  d.addEventListener('input', () => { alterado = true; });
  const tentarFechar = () => { if (!alterado || confirm('Descartar o que você preencheu?')) d.close(); };
  $('[data-fechar]', d).onclick = tentarFechar;
  if (!textoSalvar) $('[data-ok]', d).onclick = () => d.close();
  d.addEventListener('cancel', (ev) => { if (ev.target === d) { ev.preventDefault(); tentarFechar(); } });
  d.addEventListener('close', () => d.remove());
  $('form', d).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (ocupado || !aoSalvar) return;
    ocupado = true;
    let msg;
    try { msg = await aoSalvar(ev.target, ev.submitter?.value || 'salvar'); } catch { msg = 'Não foi possível salvar. Tente de novo.'; }
    ocupado = false;
    mostrarErro(msg);
    if (!msg) d.close();
  });
  if (aoExcluir) $('[data-excluir]', d).onclick = () => {
    const msg = aoExcluir();
    if (msg === null) return;
    mostrarErro(msg);
    if (!msg) d.close();
  };
  d.showModal();
  return { d, mostrarErro };
}

const campo = (rotulo, nome, valor, attrs = '') =>
  `<div class="campo"><label for="c-${nome}">${rotulo}</label><input id="c-${nome}" name="${nome}" value="${esc(valor)}" ${attrs}></div>`;
const area = (rotulo, nome, valor) =>
  `<div class="campo"><label for="c-${nome}">${rotulo}</label><textarea id="c-${nome}" name="${nome}">${esc(valor)}</textarea></div>`;
const caixaAtivo = (item, texto) => `<label class="check"><input type="checkbox" name="ativo"${item.ativo !== false ? ' checked' : ''}> ${texto}</label>`;
const valor = (f, nome) => f.elements[nome].value.trim();
function numero(f, nome) {
  return R.lerValor(valor(f, nome));
}
const emCampo = (v) => (v == null ? '' : v.toFixed(2).replace('.', ','));

function salvarCadastro(lista, item, depois) {
  if (!item.nome) return 'Informe o nome.';
  const msg = gravar((b) => {
    if (lista !== 'clientes' && b[lista].some((x) => x.id !== item.id && semAcento(x.nome) === semAcento(item.nome)))
      return 'Já existe um cadastro com esse nome.';
    guardarItem(b, lista, item);
  });
  if (msg) return msg;
  desenhar();
  avisar(`${item.nome}: cadastro salvo.`);
  depois?.(item);
}

function excluirCadastro(lista, item) {
  const usados = carregar().eventos.filter((e) => e[CADASTROS[lista].campoEvento] === item.id).length;
  if (usados) return `Não dá para excluir: há ${plural(usados, 'evento ligado', 'eventos ligados')} a este cadastro.${lista === 'clientes' ? ' Exclua os eventos antes.' : ' Desmarque "Ativo" para ele não aparecer em novos eventos.'}`;
  if (!confirm(`Excluir ${item.nome}? Isso não pode ser desfeito.`)) return null;
  const msg = gravar((b) => {
    if (b.eventos.some((e) => e[CADASTROS[lista].campoEvento] === item.id)) return 'Este cadastro passou a ter eventos.';
    b[lista] = b[lista].filter((x) => x.id !== item.id);
    if (lista === 'produtos') {
      const soFaz = b.colaboradores.find((c) => c.produtos.length === 1 && c.produtos[0] === item.id);
      if (soFaz) return `${soFaz.nome} só realiza este serviço. Ajuste o cadastro na Equipe antes de excluir.`;
      b.colaboradores.forEach((c) => { c.produtos = c.produtos.filter((p) => p !== item.id); });
    }
  });
  if (msg) return msg;
  desenhar();
  avisar(`${item.nome}: cadastro excluído.`);
}

function formCliente(id, depois) {
  const c = achar('clientes', id) || {};
  janela({
    titulo: id ? 'Editar cliente' : 'Novo cliente',
    corpo: campo('Nome', 'nome', c.nome, 'autofocus maxlength="120"')
      + `<div class="par">${campo('Telefone / WhatsApp', 'telefone', c.telefone, 'type="tel" placeholder="(11) 99999-9999"')}${campo('E-mail', 'email', c.email, 'type="email"')}</div>`
      + campo('Endereço', 'endereco', c.endereco) + area('Observações', 'obs', c.obs),
    aoSalvar: (f) => salvarCadastro('clientes', { id: id || novoId(), nome: valor(f, 'nome'), telefone: valor(f, 'telefone'), email: valor(f, 'email'), endereco: valor(f, 'endereco'), obs: valor(f, 'obs') }, depois),
    aoExcluir: id && (() => excluirCadastro('clientes', c)),
  });
}

function formColaborador(id, depois) {
  const c = achar('colaboradores', id) || { produtos: [] };
  janela({
    titulo: id ? 'Editar colaborador' : 'Novo colaborador',
    corpo: campo('Nome', 'nome', c.nome, 'autofocus maxlength="120"') + campo('Telefone / WhatsApp', 'telefone', c.telefone, 'type="tel" placeholder="(11) 99999-9999"')
      + `<fieldset class="opcoes"><legend>Serviços que realiza</legend><small>Sem nenhum marcado, ele pode realizar todos.</small>
        ${[...db.produtos].sort(porNome).map((p) => `<label><input type="checkbox" name="prod" value="${esc(p.id)}"${c.produtos.includes(p.id) ? ' checked' : ''}><span class="servico" style="--cor:${esc(p.cor)}">${esc(p.nome)}</span></label>`).join('')}</fieldset>`
      + campoSenha('Senha de acesso à agenda', 'acesso', true)
      + `<small>${c.acesso ? 'Já tem senha. Preencha só para trocar.' : 'Opcional, mínimo 4 caracteres. Com ela, o colaborador vê apenas os próprios eventos.'}</small>`
      + (c.acesso ? '<label class="check"><input type="checkbox" name="semAcesso"> Retirar o acesso dele</label>' : '')
      + area('Observações', 'obs', c.obs) + caixaAtivo(c, 'Ativo (aparece ao agendar eventos)'),
    aoSalvar: async (f) => {
      const senha = f.elements.acesso.value;
      if (senha && senha.length < 4) return 'A senha do colaborador precisa ter pelo menos 4 caracteres.';
      const acesso = f.elements.semAcesso?.checked ? null : senha ? await criarSenha(senha) : c.acesso || null;
      return salvarCadastro('colaboradores', { acesso,
      id: id || novoId(), nome: valor(f, 'nome'), telefone: valor(f, 'telefone'), obs: valor(f, 'obs'),
      produtos: [...f.querySelectorAll('[name=prod]:checked')].map((x) => x.value), ativo: f.elements.ativo.checked,
      }, depois);
    },
    aoExcluir: id && (() => excluirCadastro('colaboradores', c)),
  });
}

function formProduto(id) {
  const p = achar('produtos', id) || { duracao: 120, cor: '#0b7285' };
  janela({
    titulo: id ? 'Editar produto' : 'Novo produto',
    corpo: campo('Nome', 'nome', p.nome, 'autofocus maxlength="80"')
      + `<div class="par">${campo('Preço (R$)', 'preco', emCampo(p.preco), 'inputmode="decimal" placeholder="Opcional"')}${campo('Duração padrão (min)', 'duracao', p.duracao, 'type="number" min="5" max="1435" step="5"')}</div>`
      + campo('Cor na agenda', 'cor', p.cor, 'type="color"') + area('Descrição', 'descricao', p.descricao) + caixaAtivo(p, 'Ativo (aparece ao agendar eventos)'),
    aoSalvar: (f) => {
      const preco = numero(f, 'preco'), duracao = numero(f, 'duracao');
      if (Number.isNaN(preco)) return 'Informe o preço só com números, por exemplo 350,00.';
      if (!Number.isInteger(duracao) || duracao < 5 || duracao > 1435) return 'A duração deve ficar entre 5 e 1435 minutos.';
      return salvarCadastro('produtos', { id: id || novoId(), nome: valor(f, 'nome'), preco, duracao, cor: valor(f, 'cor'), descricao: valor(f, 'descricao'), ativo: f.elements.ativo.checked });
    },
    aoExcluir: id && (() => excluirCadastro('produtos', p)),
  });
}

/* ---------- formulário de evento ---------- */
function formEvento(id, base = {}) {
  const e = achar('eventos', id) || { data: ui.dia, inicio: '14:00', fim: '16:00', status: 'agendado', ...base };
  const opcoes = (lista, sel, vazio) => `<option value="">${vazio}</option>` + db[lista]
    .filter((x) => x.ativo !== false || x.id === sel).sort(porNome)
    .map((x) => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(x.nome)}</option>`).join('');

  const { d, mostrarErro } = janela({
    titulo: id ? 'Editar evento' : 'Novo evento',
    corpo: `
      <div class="campo"><label for="c-cliente">Cliente</label><div class="com-botao"><select id="c-cliente" name="clienteId">${opcoes('clientes', e.clienteId, 'Escolha o cliente')}</select><button type="button" class="btn" data-add="cliente">Novo</button></div></div>
      <div class="campo"><label for="c-produto">Serviço contratado</label><select id="c-produto" name="produtoId">${opcoes('produtos', e.produtoId, 'Escolha o serviço')}</select></div>
      ${campo('Data', 'data', e.data, 'type="date"')}
      <div class="par">${campo('Início', 'inicio', e.inicio, 'type="time"')}<div class="campo"><label for="c-fim">Término</label><input id="c-fim" name="fim" type="time" value="${esc(e.fim)}"><small id="vira" hidden>Termina no dia seguinte</small></div></div>
      <div class="campo"><label for="c-colab">Colaborador</label><div class="com-botao"><select id="c-colab" name="colaboradorId"></select><button type="button" class="btn" data-add="colab">Novo</button></div><small id="dica"></small></div>
      ${campo('Local', 'local', e.local, 'placeholder="Endereço ou nome do salão"')}
      <div class="par">${campo('Valor (R$)', 'valor', emCampo(e.valor), 'inputmode="decimal" placeholder="Opcional"')}
      <div class="campo"><label for="c-status">Situação</label><select id="c-status" name="status">${Object.entries(NOME_STATUS).map(([k, v]) => `<option value="${k}"${k === e.status ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
      ${area('Observações (o colaborador vê este campo)', 'obs', e.obs)}`,
    extra: id ? '' : '<button class="btn" value="outro">Salvar e incluir outro</button>',
    aoSalvar: (f, botao) => {
      const v = numero(f, 'valor');
      if (Number.isNaN(v)) return 'Informe o valor só com números, por exemplo 350,00.';
      const ev = { id: id || novoId(), valor: v };
      ['clienteId', 'produtoId', 'colaboradorId', 'data', 'inicio', 'fim', 'local', 'status', 'obs'].forEach((n) => { ev[n] = valor(f, n); });
      const msg = gravar((b) => {
        const erro = R.validarEvento(b, ev); // confere o conflito com os dados mais recentes
        if (erro) return erro;
        guardarItem(b, 'eventos', ev);
      });
      if (msg) return msg;
      ui.dia = ev.data; ui.mes = ev.data.slice(0, 7);
      if (ui.colab && ui.colab !== ev.colaboradorId) ui.colab = '';
      if (abaAtual() !== 'agenda') location.hash = 'agenda'; else desenhar();
      avisar('Evento salvo.');
      if (botao === 'outro') formEvento(null, { clienteId: ev.clienteId, data: ev.data, inicio: ev.inicio, fim: ev.fim, local: ev.local });
    },
    aoExcluir: id && (() => {
      if (!confirm(e.status === 'concluido' ? 'Este evento já foi realizado. Excluir apaga o registro do histórico e o aviso de um ano. Continuar?' : 'Excluir este evento? Isso não pode ser desfeito.')) return null;
      const msg = gravar((b) => { b.eventos = b.eventos.filter((x) => x.id !== id); });
      if (msg) return msg;
      desenhar(); avisar('Evento excluído.');
    }),
  });

  const f = $('form', d), el = f.elements;
  let fimManual = !!id, valorManual = !!id;

  // Lista a equipe e mostra quem está ocupado no horário escolhido.
  function atualizarEquipe(sel = el.colaboradorId.value) {
    const rasc = { id, data: el.data.value, inicio: el.inicio.value, fim: el.fim.value, status: el.status.value };
    const ok = R.horarioOk(rasc);
    const prod = el.produtoId.value;
    $('#vira', d).hidden = !(ok && R.viraDia(rasc));
    const aptos = db.colaboradores.filter((c) => c.id === sel || (c.ativo !== false && (!prod || !c.produtos.length || c.produtos.includes(prod)))).sort(porNome);
    let livres = 0;
    el.colaboradorId.innerHTML = '<option value="">Escolha o colaborador</option>' + aptos.map((c) => {
      const ocupado = ok && R.conflitos(db.eventos, { ...rasc, colaboradorId: c.id })[0];
      if (!ocupado) livres++;
      return `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}${ocupado ? ' disabled' : ''}>${esc(c.nome)}${ocupado ? ` (ocupado ${ocupado.inicio}–${ocupado.fim})` : ''}</option>`;
    }).join('');
    $('#dica', d).textContent = !db.colaboradores.length ? 'Cadastre um colaborador para agendar.'
      : !aptos.length ? 'Ninguém ativo na equipe realiza este serviço.'
        : !livres ? 'Toda a equipe deste serviço está ocupada neste horário.'
          : `${plural(livres, 'disponível', 'disponíveis')} neste horário`;
    const conf = ok && sel && R.conflitos(db.eventos, { ...rasc, colaboradorId: sel })[0];
    mostrarErro(conf ? `${achar('colaboradores', sel)?.nome} já está ocupado das ${conf.inicio} às ${conf.fim}. Escolha outro colaborador ou horário.` : '');
  }

  el.fim.addEventListener('input', () => { fimManual = true; });
  el.valor.addEventListener('input', () => { valorManual = true; });
  f.addEventListener('change', (ev) => {
    const p = achar('produtos', el.produtoId.value);
    if (ev.target === el.produtoId && p && !valorManual) el.valor.value = emCampo(p.preco);
    if ((ev.target === el.produtoId || ev.target === el.inicio) && p && !fimManual && el.inicio.value) el.fim.value = R.somarMinutos(el.inicio.value, p.duracao);
    if (['produtoId', 'data', 'inicio', 'fim', 'status', 'colaboradorId'].includes(ev.target.name)) atualizarEquipe();
  });
  $('[data-add=cliente]', d).onclick = () => formCliente(null, (c) => { el.clienteId.innerHTML = opcoes('clientes', c.id, 'Escolha o cliente'); });
  $('[data-add=colab]', d).onclick = () => formColaborador(null, (c) => atualizarEquipe(c.id));
  atualizarEquipe(e.colaboradorId || '');
}

/* ---------- backup e instalação ---------- */
let convite = null;
window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); convite = ev; if (abaAtual() === 'dados') desenhar(); });
window.addEventListener('appinstalled', () => { convite = null; desenhar(); });

function telaDados() {
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  tela.innerHTML = `<div class="topo"><h1>Backup</h1></div>
    <section class="bloco"><h2>Guardar uma cópia</h2>
      <p>Os cadastros ficam só neste aparelho e neste navegador. Baixe uma cópia com frequência: se você limpar os dados do navegador ou trocar de aparelho, é ela que recupera tudo.</p>
      <p>${plural(db.clientes.length, 'cliente', 'clientes')}, ${plural(db.colaboradores.length, 'colaborador', 'colaboradores')}, ${plural(db.eventos.length, 'evento', 'eventos')}</p>
      <button class="btn principal" data-acao="exportar">Baixar backup</button></section>
    <section class="bloco"><h2>Restaurar uma cópia</h2>
      <p>O conteúdo do arquivo substitui tudo o que está neste aparelho.</p>
      <button class="btn" data-acao="importar">Escolher arquivo</button><input type="file" id="arquivo" accept=".json,application/json" hidden></section>
    <section class="bloco"><h2>Senha do administrador</h2><p>Ao trocar a senha, o app gera um novo código de recuperação.</p><button class="btn" data-acao="trocar-senha">Trocar senha</button></section>
    ${instalado ? '' : `<section class="bloco"><h2>Instalar no aparelho</h2>
      <p>${convite ? 'O app abre pela tela inicial e funciona sem internet.' : 'No Android e no computador, abra o menu do navegador e escolha Instalar app. No iPhone, abra no Safari, toque em Compartilhar e em Adicionar à Tela de Início.'}</p>
      ${convite ? '<button class="btn" data-acao="instalar">Instalar app</button>' : ''}</section>`}`;
}

function exportar() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ ...carregar(), acesso: undefined }, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `face-joy-backup-${hoje()}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importar(arquivo) {
  try {
    let obj;
    try { obj = JSON.parse(await arquivo.text()); } catch { throw new Error('Este arquivo não é um backup da agenda.'); }
    const novo = R.lerBackup(obj);
    if (!confirm(`Restaurar ${plural(novo.clientes.length, 'cliente', 'clientes')} e ${plural(novo.eventos.length, 'evento', 'eventos')}? Os dados atuais deste aparelho serão substituídos.`)) return;
    const msg = gravar((b) => { Object.assign(b, novo); });
    if (msg) throw new Error(msg);
    desenhar(); avisar('Backup restaurado.');
  } catch (e) { alert(e.message); }
}

/* ---------- eventos da página ---------- */
tela.addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  const x = b.dataset;
  if (x.dia) {
    ui.dia = x.dia; ui.mes = x.dia.slice(0, 7); desenhar();
    $(`[data-dia="${x.dia}"]`)?.focus({ preventScroll: true });
  } else if (x.mes) {
    const [a, m] = ui.mes.split('-').map(Number);
    ui.mes = isoLocal(new Date(a, m - 1 + Number(x.mes), 1)).slice(0, 7);
    ui.dia = ui.mes === hoje().slice(0, 7) ? hoje() : ui.mes + '-01';
    desenhar(); $(`[data-mes="${x.mes}"]`)?.focus({ preventScroll: true });
  } else if (x.evento) { if (ehAdmin()) formEvento(x.evento); else detalheEvento(x.evento); }
  else if (x.acao === 'esqueci') formEsqueci();
  else if (x.acao === 'sair') sair();
  else if (!ehAdmin() && x.acao !== 'hoje') return;
  else if (x.mesFin) { ui.mesFin = R.somarMeses(ui.mesFin + '-01', Number(x.mesFin)).slice(0, 7); desenhar(); $(`[data-mes-fin="${x.mesFin}"]`)?.focus({ preventScroll: true }); }
  else if (x.acao === 'nova-despesa') formDespesa();
  else if (x.despesa) formDespesa(x.despesa);
  else if (x.pagar) {
    const msg = gravar((b) => { const d = b.despesas.find((y) => y.id === x.pagar); if (d) d.pago = !d.pago; });
    if (msg) alert(msg); else desenhar();
  } else if (x.acao === 'trocar-senha') formTrocarSenha();
  else if (x.novo) CADASTROS[x.novo].abrir();
  else if (x.editar) CADASTROS[x.editar].abrir(x.id);
  else if (x.lead) marcarLead(x.lead, x.st);
  else if (x.leadAgendar) agendarLead(x.leadAgendar);
  else if (x.historico) historico(x.historico);
  else if (x.agendar) formEvento(null, { clienteId: x.agendar, local: achar('clientes', x.agendar)?.endereco });
  else if (x.acao === 'novo-evento') formEvento();
  else if (x.acao === 'hoje') { ui.dia = hoje(); ui.mes = ui.dia.slice(0, 7); desenhar(); }
  else if (x.acao === 'exportar') exportar();
  else if (x.acao === 'importar') $('#arquivo').click();
  else if (x.acao === 'instalar' && convite) { const c = convite; convite = null; c.prompt(); await c.userChoice; desenhar(); }
});
tela.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target, bt = $('.principal', f), erro = $('.erro', f);
  if (bt.disabled) return;
  bt.disabled = true;
  let msg = '';
  try {
    if (f.id === 'f-primeiro') {
      msg = conferirNova(f) || (carregar().acesso ? 'A senha já foi criada em outra aba. Recarregue a página.' : '');
      if (!msg) {
        const x = await definirSenhaAdmin(f.elements.nova.value);
        msg = x.msg;
        if (!msg) { entrar({ tipo: 'admin' }); mostrarCodigo(x.codigo); return; }
      }
    } else {
      const id = f.elements.quem.value;
      if (await confere(f.elements.senha.value, id ? achar('colaboradores', id)?.acesso : db.acesso)) return entrar(id ? { tipo: 'colab', id } : { tipo: 'admin' });
      msg = 'Senha incorreta.';
      f.elements.senha.value = ''; f.elements.senha.focus();
    }
  } catch { msg = 'Este navegador não permitiu conferir a senha. Abra o app pelo endereço https.'; }
  bt.disabled = false;
  erro.textContent = msg; erro.hidden = !msg;
});
$('#sair').onclick = sair;
tela.addEventListener('input', (ev) => {
  if (ev.target.id === 'busca') { ui.busca[ev.target.dataset.lista] = ev.target.value; listarCadastro(ev.target.dataset.lista); }
});
tela.addEventListener('change', (ev) => {
  if (ev.target.id === 'filtro') { ui.colab = ev.target.value; desenhar(); $('#filtro')?.focus({ preventScroll: true }); }
  if (ev.target.id === 'filtro-fin') { ui.filtroFin = ev.target.value; desenhar(); $('#filtro-fin')?.focus({ preventScroll: true }); }
  if (ev.target.id === 'arquivo' && ev.target.files[0]) { importar(ev.target.files[0]); ev.target.value = ''; }
});
window.addEventListener('hashchange', () => { desenhar(); scrollTo(0, 0); });
window.addEventListener('storage', (ev) => { if (ev.key === CHAVE) { db = carregar(); desenhar(); } });

desenhar();
verificar();
setInterval(verificar, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) verificar(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
