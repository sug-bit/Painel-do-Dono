// Extrato do banco: lê o CSV de uma fatura de cartão ou de um extrato de conta e entende
// cada linha (entrada, saída, desconto, parcela, pagamento de fatura, investimento).
// Lógica pura, sem DOM. No navegador vira window.Extrato (depende de window.Dados);
// no Node, require("./extrato.js").
(function (root) {
  "use strict";
  const D = typeof module !== "undefined" && module.exports ? require("./dados.js") : root.Dados;
  const { norm, num, iso, addm, addMonthsISO, parseCSV } = D;
  const low = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const cents = v => Math.round(v * 100);
  const r2 = v => Math.round(v * 100) / 100;
  const P2 = n => String(n).padStart(2, "0");

  // Nomes de coluna aceitos (comparados sem acento, maiúscula ou símbolo).
  // Nubank: fatura "date,category,title,amount" (ou "date,title,amount");
  // conta "Data,Valor,Identificador,Descrição". Se o banco mudar o CSV, ajuste aqui.
  const COLS = {
    data: ["date", "data", "datadacompra", "datadolancamento", "datalancamento", "dtlancamento", "datamovimento", "datatransacao"],
    valor: ["amount", "valor", "valorrs", "valorbrl", "quantia", "montante"],
    desc: ["title", "descricao", "description", "historico", "lancamento", "estabelecimento", "detalhes", "memo"],
    categoria: ["category", "categoria"],
    id: ["identificador", "id", "transactionid", "codigo"],
    debito: ["debito", "debitos", "saida", "saidas", "valordebito"],
    credito: ["credito", "creditos", "entrada", "entradas", "valorcredito"]
  };
  function mapear(cells) {
    const n = (cells || []).map(norm), out = {};
    for (const [k, termos] of Object.entries(COLS)) {
      let j = -1;
      for (const t of termos) { j = n.indexOf(t); if (j >= 0) break; }
      if (j < 0 && k !== "id") for (const t of termos) { if (t.length < 5) continue; j = n.findIndex(c => c.startsWith(t)); if (j >= 0) break; }
      if (j >= 0) out[k] = j;
    }
    out.cab = n;
    return out;
  }
  function acharCabecalho(aoa) {
    for (let i = 0; i < Math.min(12, aoa.length); i++) {
      const m = mapear(aoa[i]);
      if (m.data != null && m.desc != null && (m.valor != null || m.debito != null || m.credito != null)) { m.linha = i; return m; }
    }
    return null;
  }
  // Arquivo com cara de extrato de banco (para o app mandar para a tela certa).
  function pareceExtrato(aoa) {
    const m = Array.isArray(aoa) && acharCabecalho(aoa);
    if (!m) return false;
    return m.cab.includes("identificador") || (m.cab.includes("title") && m.cab.includes("amount"));
  }

  // ---------- sinal: fatura (positivo = compra) ou conta (positivo = entrada) ----------
  function detectarConvencao(m, linhas) {
    if (m.debito != null || m.credito != null) return "conta";
    if (m.cab.includes("amount") || m.cab.includes("title") || m.cab.includes("category")) return "cartao";
    if (m.cab.includes("identificador")) return "conta";
    let neg = 0, pagNeg = false;
    for (const l of linhas) {
      const v = num(l[m.valor]);
      if (v < 0) { neg++; if (/pagamento recebido/.test(low(l[m.desc]))) pagNeg = true; }
    }
    return pagNeg || neg === 0 ? "cartao" : "conta";
  }

  // ---------- parcelas ----------
  const PARC = [
    /\s*[-–—]?\s*\bparcela\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/i,
    /\s*[-–—]?\s*\bparc\.?\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/i,
    /\s*[-–—]?\s*\bparcela\s*(\d{1,2})\s*de\s*(\d{1,2})\b/i,
    /\s*\((\d{1,2})\s*\/\s*(\d{1,2})\)/
  ];
  function lerParcela(desc) {
    const s = String(desc == null ? "" : desc);
    for (const re of PARC) {
      const m = s.match(re);
      if (!m) continue;
      const atual = +m[1], total = +m[2];
      if (atual < 1 || total < 2 || atual > total || total > 72) continue;
      const resto = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).replace(/\s+/g, " ").replace(/[\s\-–—]+$/, "").trim();
      return { atual, total, faltam: total - atual, descricao: resto };
    }
    return null;
  }

  // ---------- descrição legível ----------
  // "Transferência enviada pelo Pix - FULANO DE TAL - •••.123.456-•• - BANCO X" -> "Pix enviado · Fulano de Tal"
  const PREFIXOS = [
    [/^transferencia enviada pelo pix/, "Pix enviado"], [/^transferencia recebida pelo pix/, "Pix recebido"],
    [/^transferencia enviada/, "Transferência enviada"], [/^transferencia recebida/, "Transferência recebida"],
    [/^compra no debito/, "Débito"], [/^pagamento de boleto efetuado/, "Boleto"], [/^pagamento de boleto/, "Boleto"]
  ];
  const titulo = s => s === s.toUpperCase() && /[A-Z]/.test(s) ? s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, w => w.toLowerCase()) : s;
  function limparDesc(desc) {
    const s = String(desc == null ? "" : desc).replace(/\s+/g, " ").trim();
    // tira pedaços que são documento ou conta (CPF mascarado, números, "Agência: 1")
    const doc = p => /[•*]/.test(p) || (/^[\d.\-/\s]+$/.test(p) && p.replace(/\D/g, "").length >= 5) || /^(agencia|ag\b|conta\b|cc\b)/.test(low(p));
    const partes = s.split(/\s+-\s+/).filter(p => p && !doc(p));
    if (partes.length < 2) return titulo(partes[0] || s).slice(0, 110);
    const pre = PREFIXOS.find(([re]) => re.test(low(partes[0])));
    const out = pre ? `${pre[1]} · ${titulo(partes[1])}` : partes.slice(0, 2).map(titulo).join(" · ");
    return out.slice(0, 110);
  }

  // ---------- categorias (palpite por palavra-chave; no cartão vem do banco quando existe) ----------
  const CAT_SAIDA = [
    [/mercado|supermerc|atacad|assai|carrefour|hortifruti|sacolao|acougue/, "Mercado"],
    [/ifood|restaurant|lanchonete|padaria|pizza|burger|hamburg|cafeteria|\bbar\b|rappi|delivery|sushi/, "Alimentação"],
    [/\buber\b|\b99\b|99app|cabify|posto|combustiv|ipiranga|shell|estacionamento|pedagio|sem parar|\bmetro\b|onibus|bilhete unico/, "Transporte"],
    [/farmacia|drogaria|droga|raia|pague menos|hospital|clinica|laboratorio|unimed|odonto|amil|hapvida/, "Saúde"],
    [/aluguel|condominio|imobiliaria/, "Moradia"],
    [/energia|\benel\b|cemig|copel|\blight\b|celesc|coelba|sabesp|saneamento|\bagua\b|comgas|\bgas\b|internet|\bvivo\b|\bclaro\b|\btim\b|oi fibra/, "Contas da casa"],
    [/netflix|spotify|prime video|amazon prime|disney|\bhbo\b|\bmax\b|youtube|apple\.com|icloud|deezer|globoplay|google one|chatgpt|openai/, "Assinaturas"],
    [/escola|faculdade|universidade|curso|udemy|alura|colegio/, "Educação"],
    [/\biof\b|juros|multa|tarifa|anuidade|encargo/, "Juros e tarifas"],
    [/boleto/, "Boletos"],
    [/\bpix\b|transferencia|\bted\b|\bdoc\b/, "Pix e transferências"]
  ];
  const CAT_ENTRADA = [
    [/salario|folha|proventos|pro-labore|pro labore/, "Salário"],
    [/rendimento|juros sobre|dividendo/, "Rendimentos"],
    [/\bpix\b/, "Pix recebido"], [/transferencia|\bted\b|\bdoc\b/, "Transferência recebida"]
  ];
  function palpite(desc, tipo) {
    const n = low(desc), lista = tipo === "entrada" ? CAT_ENTRADA : CAT_SAIDA;
    for (const [re, cat] of lista) if (re.test(n)) return cat;
    return tipo === "entrada" ? "Receita" : "Outros";
  }
  const catBanco = c => { const s = String(c == null ? "" : c).trim(); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ""; };

  // ---------- classificação de uma linha ----------
  // mov > 0: dinheiro saindo do bolso; mov < 0: entrando (já com a convenção aplicada).
  const RE_FATURA = /\bpagamento (de |da )?fatura\b|\bpag(to|amento)?\.? fatura\b|\bpgto\.? fatura\b|\bfatura (do )?cart(ao|oes)\b|\bfatura nubank\b/;
  const RE_INVEST = /\baplica(cao|coes|do)\b|\bdinheiro guardado\b|\bguardad[oa]\b|\bcaixinhas?\b|\b(rdb|cdb|lci|lca)\b|\btesouro direto\b|\bpoupanca\b|\bresgates?\b|\bresgatad[oa]\b/;
  function classificar(desc, mov, fonte) {
    const n = low(desc);
    if (fonte === "cartao") {
      if (mov > 0) return { tipo: "saida", kind: "compra", motivo: "Compra no cartão" };
      if (/\bpagamento recebido\b|\bpagamento (em dia|efetuado|da fatura|de fatura)\b/.test(n)) return { tipo: "neutro", kind: "pagamento-fatura", motivo: "Pagamento da fatura anterior: fica fora das contas" };
      const kind = /antecipa/.test(n) ? "antecipacao" : /estorno|cancelad|devoluc/.test(n) ? "estorno" : /cashback/.test(n) ? "cashback" : "credito";
      return { tipo: "desconto", kind, motivo: "Crédito no cartão: abate o gasto, não é renda" };
    }
    if (RE_FATURA.test(n)) return { tipo: "neutro", kind: "pagamento-fatura", motivo: "Pagamento de fatura: os gastos já vêm da fatura do cartão" };
    if (RE_INVEST.test(n)) return mov > 0
      ? { tipo: "neutro", kind: "aplicacao", motivo: "Dinheiro guardado: continua seu, fica fora das contas" }
      : { tipo: "neutro", kind: "resgate", motivo: "Resgate de investimento: fica fora das contas" };
    if (mov < 0 && /\bestorno\b|\breembolso\b|\bdevolucao\b|\bcashback\b/.test(n)) return { tipo: "desconto", kind: "estorno", motivo: "Estorno: abate o gasto" };
    return mov < 0 ? { tipo: "entrada", kind: "entrada", motivo: "Dinheiro entrando" } : { tipo: "saida", kind: "saida", motivo: "Dinheiro saindo" };
  }

  // ---------- ids estáveis (reimportar não duplica) ----------
  function hash(s) {
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519); b ^= b >>> 13; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  // Fatura: as compras entram no mês em que a fatura vence. Sem vencimento informado,
  // usa o primeiro dia "diaVencimento" depois da última compra.
  function inferirVencimento(datas, dia) {
    dia = Math.min(28, Math.max(1, +dia || 10));
    const ult = datas.filter(Boolean).sort().pop();
    if (!ult) return null;
    let ym = ult.slice(0, 7);
    if (+ult.slice(8, 10) >= dia) ym = addm(ym, 1);
    return `${ym}-${P2(dia)}`;
  }

  /**
   * Lê o texto (ou matriz de células) de um CSV de banco.
   * opts: { convencao: 'cartao'|'conta', vencimento: 'AAAA-MM-DD', diaVencimento, projetar, hoje }
   * Devolve { fonte, detectada, vencimento, registros, relatorio: { ignoradas, lidas } } ou { erro }.
   */
  function ler(texto, opts) {
    opts = Object.assign({ projetar: true, hoje: new Date().toLocaleDateString("sv-SE") }, opts || {});
    const aoa = Array.isArray(texto) ? texto : parseCSV(texto);
    const m = acharCabecalho(aoa);
    if (!m) return { erro: "Não reconheci este arquivo. Use o CSV exportado pelo app ou site do banco, com colunas de data, valor e descrição." };
    const linhas = aoa.slice(m.linha + 1);
    const detectada = detectarConvencao(m, linhas);
    const fonte = opts.convencao === "cartao" || opts.convencao === "conta" ? opts.convencao : detectada;
    const ignoradas = [], base = [];

    linhas.forEach((l, k) => {
      const linha = m.linha + k + 2;
      if (!l || l.every(c => String(c == null ? "" : c).trim() === "")) return;
      const bruto = String(l[m.desc] == null ? "" : l[m.desc]).replace(/\s+/g, " ").trim();
      if (!bruto) return ignoradas.push({ linha, motivo: "linha sem descrição" });
      const data = iso(l[m.data]);
      if (!data) return ignoradas.push({ linha, motivo: `data inválida ("${String(l[m.data] || "").slice(0, 20)}")` });
      let v;
      if (m.valor != null) v = num(l[m.valor]);
      else {
        const c = m.credito != null ? num(l[m.credito]) : NaN, d = m.debito != null ? num(l[m.debito]) : NaN;
        v = Number.isFinite(c) || Number.isFinite(d) ? (Number.isFinite(c) ? Math.abs(c) : 0) - (Number.isFinite(d) ? Math.abs(d) : 0) : NaN;
      }
      if (!Number.isFinite(v)) return ignoradas.push({ linha, motivo: `valor inválido ("${String(l[m.valor] || "").slice(0, 20)}")` });
      if (v === 0) return ignoradas.push({ linha, motivo: "valor zero" });
      const mov = fonte === "cartao" && m.valor != null ? v : -v;
      const idBanco = m.id != null ? String(l[m.id] == null ? "" : l[m.id]).trim().replace(/[^\w-]/g, "").slice(0, 36) : "";
      base.push({ linha, data, mov, bruto, cat: m.categoria != null ? catBanco(l[m.categoria]) : "", idBanco });
    });

    const vencimento = fonte === "cartao"
      ? (iso(opts.vencimento) || inferirVencimento(base.map(b => b.data), opts.diaVencimento))
      : null;

    const vistos = new Map(), registros = [];
    const ocorrencia = chave => { const n = (vistos.get(chave) || 0) + 1; vistos.set(chave, n); return n; };
    for (const b of base) {
      const c = classificar(b.bruto, b.mov, fonte);
      const p = lerParcela(b.bruto);
      const descricao = limparDesc(p ? p.descricao || b.bruto : b.bruto);
      const valor = r2(Math.abs(b.mov));
      const data = fonte === "cartao" ? vencimento : b.data;
      const categoria = c.tipo === "neutro" ? "" : (b.cat || palpite(b.bruto, c.tipo === "entrada" ? "entrada" : "saida"));
      let id, mesOrigem = null, chaveP = null;
      if (p) {
        // A mesma parcela tem o mesmo id na fatura deste mês e na do próximo (e na projeção).
        mesOrigem = addm(data.slice(0, 7), -(p.atual - 1));
        chaveP = ["p", fonte, norm(p.descricao || b.bruto), cents(valor), p.total, mesOrigem].join("|");
        chaveP += "|" + ocorrencia(chaveP);
        id = "x" + hash(chaveP) + "-" + p.atual;
      } else if (b.idBanco) id = "b" + b.idBanco;
      else { const k = [fonte, b.data, cents(b.mov), norm(b.bruto)].join("|"); id = "x" + hash(k + "|" + ocorrencia(k)); }
      const status = data > opts.hoje || (fonte === "cartao" && data === opts.hoje) ? "aberto" : "pago";
      const reg = {
        id, tipo: c.tipo, kind: c.kind, descricao, valor, data, dataOriginal: b.data, categoria, status,
        parcela: p ? { atual: p.atual, total: p.total, faltam: p.faltam } : null,
        projetada: false, origem: "extrato", fonte, motivo: c.motivo, linha: b.linha
      };
      registros.push(reg);
      if (p && p.faltam > 0 && opts.projetar && (c.tipo === "saida" || c.tipo === "desconto")) {
        for (let k = p.atual + 1; k <= p.total; k++) {
          registros.push(Object.assign({}, reg, {
            id: "x" + hash(chaveP) + "-" + k, data: addMonthsISO(data, k - p.atual), status: "aberto",
            parcela: { atual: k, total: p.total, faltam: p.total - k }, projetada: true, pai: id,
            motivo: "Parcela futura criada pelo app"
          }));
        }
      }
    }
    return { fonte, detectada, vencimento, registros, relatorio: { ignoradas, lidas: base.length } };
  }

  // Troca o tipo de um registro (correção por toque). As parcelas futuras seguem o original.
  function reclassificar(registros, id, tipo) {
    if (!["entrada", "saida", "desconto", "neutro"].includes(tipo)) return registros;
    return registros.map(r => r.id === id || r.pai === id ? Object.assign({}, r, {
      tipo, corrigido: true, motivo: "Corrigido por você",
      categoria: r.categoria || (tipo === "neutro" ? "" : palpite(r.descricao, tipo === "entrada" ? "entrada" : "saida"))
    }) : r);
  }

  // Mesmas regras dos painéis: desconto abate o gasto, neutro fica fora, parcela futura vai para "a vencer".
  function resumo(registros) {
    const s = { entradas: 0, saidas: 0, descontos: 0, gasto: 0, sobra: 0, aVencer: 0, guardado: 0, pagamentosFatura: 0 };
    for (const r of registros || []) {
      if (r.projetada) { if (r.tipo === "saida") s.aVencer += r.valor; else if (r.tipo === "desconto") s.aVencer -= r.valor; continue; }
      if (r.tipo === "entrada") s.entradas += r.valor;
      else if (r.tipo === "saida") s.saidas += r.valor;
      else if (r.tipo === "desconto") s.descontos += r.valor;
      else if (r.kind === "aplicacao") s.guardado += r.valor;
      else if (r.kind === "resgate") s.guardado -= r.valor;
      else if (r.kind === "pagamento-fatura") s.pagamentosFatura += r.valor;
    }
    for (const k of Object.keys(s)) s[k] = r2(s[k]);
    s.gasto = r2(s.saidas - s.descontos);
    s.sobra = r2(s.entradas - s.gasto);
    return s;
  }

  const api = { COLS, ler, resumo, reclassificar, classificar, lerParcela, limparDesc, palpite, inferirVencimento, pareceExtrato, hash };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Extrato = api;
})(typeof window !== "undefined" ? window : globalThis);
