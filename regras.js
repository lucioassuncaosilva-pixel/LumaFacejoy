/* Regras de negócio: sem tela e sem armazenamento, para ficar fácil de testar e alterar. */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.Regras = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
  const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
  const RE_COR = /^#[0-9a-f]{6}$/i;
  const STATUS = ['agendado', 'concluido', 'cancelado'];

  // Produtos que já vêm cadastrados na primeira abertura.
  const PRODUTOS_INICIAIS = [
    { id: 'p-camarim', nome: 'Camarim fashion', cor: '#d6336c' },
    { id: 'p-pintura', nome: 'Pintura', cor: '#e8590c' },
    { id: 'p-penteado', nome: 'Penteado', cor: '#7048e8' },
    { id: 'p-balao', nome: 'Escultura de balão', cor: '#1c7ed6' },
    { id: 'p-recreacao', nome: 'Recreação', cor: '#2b8a3e' },
  ];

  function bancoInicial() {
    return {
      versao: 1,
      clientes: [],
      colaboradores: [],
      produtos: PRODUTOS_INICIAIS.map((p) => ({ ...p, preco: null, duracao: 120, ativo: true, descricao: '' })),
      eventos: [],
      leads: [],
      despesas: [],
      acesso: null, // senha do administrador (guardada embaralhada)
    };
  }

  function minutos(hora) {
    const [h, m] = hora.split(':').map(Number);
    return h * 60 + m;
  }

  function somarMinutos(hora, qtd) {
    const t = (minutos(hora) + qtd) % 1440;
    return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }

  function dataValida(data) {
    if (!RE_DATA.test(data || '')) return false;
    const d = new Date(data + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === data;
  }

  const viraDia = (ev) => minutos(ev.fim) < minutos(ev.inicio);

  // Converte para minutos absolutos. Término menor que o início = termina no dia seguinte.
  function intervalo(ev) {
    const dia = Date.parse(ev.data + 'T00:00:00Z') / 60000;
    return {
      ini: dia + minutos(ev.inicio),
      fim: dia + minutos(ev.fim) + (viraDia(ev) ? 1440 : 0),
    };
  }

  // Eventos do mesmo colaborador que se sobrepõem a "ev".
  // Um evento que começa exatamente quando o outro termina é permitido.
  function conflitos(eventos, ev) {
    if (!ev.colaboradorId || ev.status === 'cancelado') return [];
    const a = intervalo(ev);
    return eventos.filter((o) => {
      if (o.id === ev.id || o.colaboradorId !== ev.colaboradorId || o.status === 'cancelado') return false;
      const b = intervalo(o);
      return a.ini < b.fim && b.ini < a.fim;
    });
  }

  function horarioOk(ev) {
    return dataValida(ev.data) && RE_HORA.test(ev.inicio || '') && RE_HORA.test(ev.fim || '') && ev.inicio !== ev.fim;
  }

  function validarEvento(banco, ev) {
    const tem = (lista, id) => banco[lista].some((x) => x.id === id);
    if (!tem('clientes', ev.clienteId)) return 'Escolha o cliente.';
    if (!tem('produtos', ev.produtoId)) return 'Escolha o serviço contratado.';
    if (!dataValida(ev.data)) return 'Informe uma data válida.';
    if (!RE_HORA.test(ev.inicio || '') || !RE_HORA.test(ev.fim || '')) return 'Informe o horário de início e de término.';
    if (ev.inicio === ev.fim) return 'O término precisa ser diferente do início.';
    if (!tem('colaboradores', ev.colaboradorId)) return 'Escolha o colaborador que vai realizar o evento.';
    const c = conflitos(banco.eventos, ev)[0];
    if (c) {
      const colab = banco.colaboradores.find((x) => x.id === ev.colaboradorId);
      const cli = banco.clientes.find((x) => x.id === c.clienteId);
      const dia = c.data.split('-').reverse().join('/');
      return `${colab.nome} já está no evento de ${cli ? cli.nome : 'outro cliente'} em ${dia}, das ${c.inicio} às ${c.fim}. Escolha outro colaborador ou horário.`;
    }
    return '';
  }

  /* ----- financeiro ----- */
  const CATEGORIAS = ['Material', 'Pagamento de colaborador', 'Transporte', 'Alimentação', 'Marketing', 'Equipamento', 'Impostos e taxas', 'Outros'];
  const centavos = (v) => Math.round((v || 0) * 100);
  const somar = (lista) => lista.reduce((t, x) => t + centavos(x.valor), 0) / 100;

  // "1.500", "1.500,00", "1500,5" e "1500.50" viram número. Vazio = null; inválido = NaN.
  function lerValor(texto) {
    let v = String(texto).trim().replace(/^R\$\s*/, '');
    if (!v) return null;
    if (v.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(v)) {
      if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(v)) return NaN;
      v = v.replace(/\./g, '').replace(',', '.');
    }
    return /^\d+(\.\d{1,2})?$/.test(v) ? Number(v) : NaN;
  }

  function validarDespesa(d) {
    if (!d.descricao) return 'Informe a descrição da despesa.';
    if (typeof d.valor !== 'number' || !isFinite(d.valor) || d.valor <= 0) return 'Informe o valor só com números, por exemplo 350,00.';
    if (!dataValida(d.data)) return 'Informe uma data de vencimento válida.';
    return '';
  }

  // mes = "2026-12". Resultado = valor dos eventos realizados menos as despesas do mês.
  function resumoMes(banco, mes) {
    const despesas = banco.despesas.filter((d) => d.data.startsWith(mes));
    const realizados = banco.eventos.filter((e) => e.status === 'concluido' && e.data.startsWith(mes));
    const porCategoria = CATEGORIAS.map((c) => ({ nome: c, total: somar(despesas.filter((d) => d.categoria === c)) }))
      .filter((c) => c.total).sort((a, b) => b.total - a.total);
    const eventos = somar(realizados), total = somar(despesas);
    return {
      despesas, porCategoria, eventos, total,
      aPagar: somar(despesas.filter((d) => !d.pago)),
      resultado: (centavos(eventos) - centavos(total)) / 100,
      semValor: realizados.filter((e) => e.valor == null).length,
    };
  }

  /* ----- eventos realizados e leads ----- */
  const MESES_PARA_AVISAR = 10; // 10 meses depois do evento = faltam 2 meses para completar um ano
  const STATUS_LEAD = ['novo', 'contatado', 'perdido'];

  // Soma meses sem pular de mês (31/12 + 2 meses = 28 ou 29/02).
  function somarMeses(data, qtd) {
    const [a, m, d] = data.split('-').map(Number);
    const ultimo = new Date(Date.UTC(a, m - 1 + qtd + 1, 0));
    ultimo.setUTCDate(Math.min(d, ultimo.getUTCDate()));
    return ultimo.toISOString().slice(0, 10);
  }

  // Marca como concluído todo evento agendado cujo término já passou. Devolve quantos mudaram.
  function concluirPassados(banco, data, hora) {
    const agora = Date.parse(data + 'T00:00:00Z') / 60000 + minutos(hora);
    let n = 0;
    banco.eventos.forEach((e) => {
      if (e.status === 'agendado' && intervalo(e).fim <= agora) { e.status = 'concluido'; n++; }
    });
    return n;
  }

  // Um lead por cliente e data de evento realizado (vários serviços na mesma festa contam uma vez).
  // situacao: aguardando (ainda não chegou a hora), novo, contatado, perdido ou reservado.
  function listarLeads(banco, hoje) {
    const grupos = new Map();
    banco.eventos.filter((e) => e.status === 'concluido').forEach((e) => {
      const id = e.clienteId + '|' + e.data;
      if (!grupos.has(id)) grupos.set(id, { id, clienteId: e.clienteId, data: e.data, eventos: [] });
      grupos.get(id).eventos.push(e);
    });
    return [...grupos.values()].map((l) => {
      l.aviso = somarMeses(l.data, MESES_PARA_AVISAR);
      l.aniversario = somarMeses(l.data, 12);
      const limite = somarMeses(l.data, 14);
      // Já tem outro evento perto do aniversário: o cliente voltou, não precisa avisar.
      const voltou = banco.eventos.some((e) => e.clienteId === l.clienteId && e.status !== 'cancelado' && e.data >= l.aviso && e.data <= limite);
      const salvo = (banco.leads || []).find((x) => x.id === l.id);
      l.situacao = voltou ? 'reservado' : hoje < l.aviso ? 'aguardando' : salvo ? salvo.status : 'novo';
      return l;
    }).sort((a, b) => a.aniversario.localeCompare(b.aniversario));
  }

  // Confere um arquivo de backup antes de aceitar. Devolve o banco limpo ou lança erro.
  function lerBackup(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('Este arquivo não é um backup da agenda.');
    const listas = ['clientes', 'colaboradores', 'produtos', 'eventos'];
    for (const l of listas) {
      if (!Array.isArray(obj[l])) throw new Error('Este arquivo não é um backup da agenda.');
      const ids = new Set();
      for (const x of obj[l]) {
        if (!x || typeof x.id !== 'string' || !x.id || ids.has(x.id)) throw new Error(`O backup tem um registro inválido em "${l}".`);
        if (l !== 'eventos' && (typeof x.nome !== 'string' || !x.nome.trim())) throw new Error(`O backup tem um registro sem nome em "${l}".`);
        ids.add(x.id);
      }
    }
    const txt = (v) => (v == null ? '' : String(v));
    const num = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
    const banco = {
      versao: 1,
      clientes: obj.clientes.map((c) => ({ id: c.id, nome: c.nome, telefone: txt(c.telefone), email: txt(c.email), endereco: txt(c.endereco), obs: txt(c.obs) })),
      colaboradores: obj.colaboradores.map((c) => ({
        id: c.id, nome: c.nome, telefone: txt(c.telefone), ativo: c.ativo !== false, obs: txt(c.obs),
        acesso: c.acesso && typeof c.acesso.sal === 'string' && typeof c.acesso.hash === 'string' ? { sal: c.acesso.sal, hash: c.acesso.hash } : null,
        produtos: Array.isArray(c.produtos) ? c.produtos.filter((p) => typeof p === 'string') : [],
      })),
      produtos: obj.produtos.map((p) => ({
        id: p.id, nome: p.nome, descricao: txt(p.descricao), preco: num(p.preco),
        duracao: num(p.duracao) || 120, cor: RE_COR.test(p.cor) ? p.cor : '#5c6784', ativo: p.ativo !== false,
      })),
      eventos: [],
    };
    for (const e of obj.eventos) {
      const ev = {
        id: e.id, clienteId: e.clienteId, produtoId: e.produtoId, colaboradorId: e.colaboradorId,
        data: e.data, inicio: e.inicio, fim: e.fim, local: txt(e.local), valor: num(e.valor), obs: txt(e.obs),
        status: STATUS.includes(e.status) ? e.status : 'agendado',
      };
      const erro = validarEvento(banco, ev);
      if (erro) throw new Error('O backup tem um evento com problema: ' + erro);
      banco.eventos.push(ev);
    }
    // Backups feitos antes da tela de leads não têm esta lista.
    banco.leads = (Array.isArray(obj.leads) ? obj.leads : [])
      .filter((l) => l && typeof l.id === 'string' && STATUS_LEAD.includes(l.status))
      .map((l) => ({ id: l.id, status: l.status }));
    const vistos = new Set();
    banco.despesas = (Array.isArray(obj.despesas) ? obj.despesas : []).map((d) => {
      const x = { id: d?.id, descricao: txt(d?.descricao), categoria: CATEGORIAS.includes(d?.categoria) ? d.categoria : 'Outros', valor: d?.valor, data: d?.data, pago: d?.pago === true, obs: txt(d?.obs) };
      const erro = typeof x.id !== 'string' || !x.id || vistos.has(x.id) ? 'registro inválido.' : validarDespesa(x);
      if (erro) throw new Error('O backup tem uma despesa com problema: ' + erro);
      vistos.add(x.id);
      return x;
    });
    delete banco.acesso; // a senha do administrador não viaja no backup
    return banco;
  }

  return { bancoInicial, minutos, somarMinutos, intervalo, viraDia, conflitos, horarioOk, validarEvento, lerBackup, somarMeses, concluirPassados, listarLeads, CATEGORIAS, lerValor, validarDespesa, resumoMes, RE_COR };
});
