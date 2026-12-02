// Tela "Trazer extrato do banco": soltar o CSV, ver a prévia e corrigir por toque.
// Sem <form> e sem onclick inline (CSP). Depende de window.Extrato e window.Dados.
// Uso: ImportarExtrato.abrir({ existentes, salvar, aoSalvar, lancamentos, arquivo })
(function (root) {
  "use strict";
  const K = "painel-do-dono:extrato";
  const LIMITE = 5 * 1024 * 1024;
  const E = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const brl = n => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
  const fd = d => d ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const mesCurto = d => MESES[+d.slice(5, 7) - 1] + "/" + d.slice(2, 4);
  const hoje = () => new Date().toLocaleDateString("sv-SE");
  const TAG = { saida: "Saída", entrada: "Entrada", desconto: "Desconto", neutro: "Fora das contas" };
  const CICLO = { saida: "desconto", desconto: "entrada", entrada: "neutro", neutro: "saida" };
  const pref = () => { try { return JSON.parse(localStorage.getItem(K) || "{}") || {}; } catch (e) { return {}; } };
  const guardarPref = o => { try { localStorage.setItem(K, JSON.stringify(Object.assign(pref(), o))); } catch (e) { } };

  let S = null, el = null, voltarFoco = null;

  async function lerTexto(file) {
    const buf = await file.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { return new TextDecoder("windows-1252").decode(buf); }
  }

  function abrir(opts) {
    if (!root.Extrato || !root.Dados) return;
    fechar();
    S = { opts: opts || {}, texto: "", nome: "", conv: null, venc: null, projetar: true, ajustes: new Map(), lim: 80, erro: "", res: null, lendo: false };
    voltarFoco = document.activeElement;
    el = document.createElement("div");
    el.className = "sheet ix";
    el.innerHTML = '<div class="sh-bg" data-ix-fechar="1"></div><div class="sh-p ix-p" role="dialog" aria-modal="true" aria-labelledby="ix-t" tabindex="-1"></div>';
    document.body.appendChild(el);
    document.body.classList.add("ix-aberto");
    el.addEventListener("click", onClick);
    el.addEventListener("change", onChange);
    el.addEventListener("dragover", e => { e.preventDefault(); const z = el.querySelector(".ix-drop"); if (z) z.classList.add("on"); });
    el.addEventListener("dragleave", e => { if (e.target.classList && e.target.classList.contains("ix-drop")) e.target.classList.remove("on"); });
    el.addEventListener("drop", e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) carregar(f); });
    document.addEventListener("keydown", onKey);
    desenhar();
    el.querySelector(".ix-p").focus();
    if (S.opts.arquivo) carregar(S.opts.arquivo);
  }
  function fechar() {
    if (!el) return;
    document.removeEventListener("keydown", onKey);
    el.remove(); el = null; S = null;
    document.body.classList.remove("ix-aberto");
    if (voltarFoco && voltarFoco.focus) try { voltarFoco.focus(); } catch (e) { }
  }
  function onKey(e) { if (e.key === "Escape") fechar(); }

  async function carregar(file) {
    S.erro = ""; S.res = null; S.ajustes = new Map();
    try {
      if (file.size > LIMITE) throw new Error("Arquivo muito grande (limite de 5 MB).");
      if (!/\.(csv|txt)$/i.test(file.name)) throw new Error("Use o arquivo CSV do banco. OFX e PDF ainda não são aceitos.");
      S.lendo = true; desenhar();
      S.texto = await lerTexto(file); S.nome = file.name;
      S.conv = null; S.venc = null;
      processar();
    } catch (e) { S.erro = e.message || "Não foi possível ler o arquivo."; }
    S.lendo = false;
    if (el) desenhar();
  }
  function processar() {
    const p = pref();
    const res = root.Extrato.ler(S.texto, { convencao: S.conv, vencimento: S.venc, diaVencimento: p.dia, projetar: true, hoje: hoje() });
    if (res.erro) { S.erro = res.erro; S.res = null; return; }
    S.conv = res.fonte; S.venc = res.vencimento;
    let regs = res.registros;
    for (const [id, tipo] of S.ajustes) regs = root.Extrato.reclassificar(regs, id, tipo);
    S.res = Object.assign({}, res, { registros: regs });
  }

  // O que vai de fato para o app.
  function selecao() {
    const ja = S.opts.existentes ? S.opts.existentes() : new Set();
    const validos = S.res.registros.filter(r => r.tipo !== "neutro" && (S.projetar || !r.projetada));
    const novos = validos.filter(r => !ja.has(r.id));
    return { ja, novos, dup: validos.length - novos.length };
  }

  // Lançamento manual de fatura no mesmo mês ("Cartão Nubank" do exemplo) contaria duas vezes.
  function avisos() {
    const out = [];
    if (S.conv === "cartao" && S.venc && S.opts.lancamentos) {
      const ym = S.venc.slice(0, 7);
      // fatura lançada à mão: categoria "Cartão e crédito" (compras importadas têm a categoria do banco)
      const manuais = S.opts.lancamentos().filter(x => x.tipo === "saida" && x.data.startsWith(ym) && !root.Dados.parcelaDe(x.cliente)
        && root.Dados.catOf(x.nat) === "Crédito" && /cart[aã]o|fatura|nubank/i.test(x.cliente + " " + x.nat));
      manuais.slice(0, 2).forEach(x => out.push(`Você já tem “${x.cliente}” (${brl(x.valor)}) em ${mesCurto(x.data)}. Se for esta mesma fatura, apague-o depois de importar para não contar duas vezes.`));
    }
    const r = root.Extrato.resumo(S.res.registros);
    if (S.conv === "conta" && r.pagamentosFatura > 0) out.push(`${brl(r.pagamentosFatura)} em pagamento de fatura ficaram fora das contas. Os gastos do cartão aparecem quando você trouxer a fatura. Se não for trazer, toque em “Fora das contas” para contar como saída.`);
    return out;
  }

  function linha(r, ja) {
    const p = r.parcela ? `<span class="ix-parc">${r.parcela.atual}/${r.parcela.total}</span>` : "";
    const quando = r.fonte === "cartao" && r.dataOriginal && !r.projetada ? `compra ${fd(r.dataOriginal)}` : fd(r.data);
    const existe = ja.has(r.id) && r.tipo !== "neutro";
    const meta = [quando, r.categoria, existe ? "já está no app" : ""].filter(Boolean).map(E).join(" · ");
    const sinal = r.tipo === "entrada" ? "+" : r.tipo === "desconto" ? "−" : r.tipo === "neutro" ? "" : "−";
    const val = r.tipo === "desconto" ? `<b class="pos">${sinal}${brl(r.valor)}</b>` : `<b class="${r.tipo === "entrada" ? "pos" : ""}">${sinal}${brl(r.valor)}</b>`;
    const tag = r.projetada
      ? `<span class="ix-tag ${r.tipo}">${TAG[r.tipo]}</span>`
      : `<button type="button" class="ix-tag ${r.tipo}" data-ix-tag="${E(r.id)}" aria-label="${E(r.descricao)}: ${TAG[r.tipo]}. Toque para mudar o tipo" title="${E(r.motivo || "")}">${TAG[r.tipo]}</button>`;
    return `<div class="ix-l${existe ? " dup" : ""}${r.tipo === "neutro" ? " neu" : ""}"><span class="m"><b>${E(r.descricao)} ${p}</b><small>${meta}</small></span><span class="r">${val}${tag}</span></div>`;
  }

  function desenhar() {
    if (!el) return;
    const box = el.querySelector(".ix-p");
    const topo = `<div class="ix-h"><h2 id="ix-t">Trazer extrato do banco</h2><button type="button" class="ix-x" data-ix-fechar="1" aria-label="Fechar">✕</button></div>`;
    if (!S.res) {
      box.innerHTML = `${topo}
<p class="note" style="margin-top:4px">Envie o CSV da fatura do cartão ou do extrato da conta. O app separa entradas, saídas, parcelas e descontos.</p>
<label class="ix-drop${S.lendo ? " on" : ""}"><input type="file" id="ix-file" accept=".csv,.txt,text/csv" class="ix-file">
<span class="ix-ico" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m0 0L8 7m4-4l4 4M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4"/></svg></span>
<b>${S.lendo ? "Lendo o arquivo…" : "Solte o arquivo CSV aqui"}</b><small>ou toque para escolher</small></label>
${S.erro ? `<div class="panel rel err" role="alert"><b>Não foi possível ler</b><p>${E(S.erro)}</p></div>` : ""}
<details class="adv"><summary>Como baixar o CSV</summary><p class="note">No app ou no site do banco, abra a fatura do cartão ou o extrato da conta e procure a opção de exportar. Escolha o formato CSV. No Nubank, a fatura e o extrato da conta podem ser exportados em CSV.</p></details>
<p class="note">O arquivo é lido só neste aparelho. Nada é enviado para a internet.</p>`;
      return;
    }
    const regs = S.res.registros, { ja, novos, dup } = selecao();
    const atuais = regs.filter(r => !r.projetada), futuras = regs.filter(r => r.projetada);
    const sm = root.Extrato.resumo(regs.filter(r => S.projetar || !r.projetada));
    const ign = S.res.relatorio.ignoradas, av = avisos();
    const fora = [sm.pagamentosFatura ? `pagamento de fatura ${brl(sm.pagamentosFatura)}` : "", sm.guardado ? `${sm.guardado > 0 ? "guardado" : "resgatado"} ${brl(Math.abs(sm.guardado))}` : ""].filter(Boolean);
    box.innerHTML = `${topo}
<p class="note ix-arq" style="margin-top:2px">${E(S.nome)} · ${S.res.relatorio.lidas} linha(s)</p>
<div class="seg ix-seg" role="group" aria-label="Tipo de arquivo"><button type="button" data-ix-conv="cartao" class="${S.conv === "cartao" ? "on" : ""}" aria-pressed="${S.conv === "cartao"}">Fatura do cartão</button><button type="button" data-ix-conv="conta" class="${S.conv === "conta" ? "on" : ""}" aria-pressed="${S.conv === "conta"}">Extrato da conta</button></div>
${S.conv !== S.res.detectada ? `<p class="note">Você trocou o tipo detectado. Confira os sinais dos valores abaixo.</p>` : ""}
${S.conv === "cartao" ? `<label class="f">Vencimento desta fatura<input type="date" id="ix-venc" value="${E(S.venc || "")}"></label><p class="note" style="margin-top:6px">As compras entram no mês em que a fatura vence, que é quando o dinheiro sai.</p>` : ""}
${futuras.length ? `<label class="ix-chk"><input type="checkbox" id="ix-proj"${S.projetar ? " checked" : ""}> <span>Criar as próximas parcelas (${futuras.length})<small>Ficam em aberto nos próximos meses e não entram na sobra deste mês.</small></span></label>` : ""}
${av.map(a => `<p class="ix-av" role="note">${E(a)}</p>`).join("")}
<div class="ix-res">
<div><small>Entrou</small><b class="pos">${brl(sm.entradas)}</b></div>
<div><small>Saiu</small><b>${brl(sm.saidas)}</b></div>
<div><small>Descontos</small><b>${sm.descontos ? "−" + brl(sm.descontos) : brl(0)}</b></div>
<div><small>${S.conv === "cartao" ? "Gasto da fatura" : "Sobrou"}</small><b class="${S.conv === "cartao" ? "" : sm.sobra < 0 ? "neg" : "pos"}">${brl(S.conv === "cartao" ? sm.gasto : sm.sobra)}</b></div>
</div>
${fora.length || (S.projetar && sm.aVencer) ? `<p class="note" style="margin-top:8px">${fora.length ? "Fora das contas: " + fora.join(" · ") + ". " : ""}${S.projetar && sm.aVencer ? `Parcelas a vencer: ${brl(sm.aVencer)}.` : ""}</p>` : ""}
<p class="note">Toque na etiqueta de uma linha para mudar o tipo: Saída → Desconto → Entrada → Fora das contas.</p>
<div class="ix-lista">${atuais.slice(0, S.lim).map(r => linha(r, ja)).join("")}</div>
${atuais.length > S.lim ? `<div class="acts"><button type="button" class="btn ghost" data-ix-mais="1">Ver mais (${atuais.length - S.lim})</button></div>` : ""}
${futuras.length && S.projetar ? `<details class="adv"><summary>Parcelas futuras (${futuras.length})</summary><div class="ix-lista">${futuras.slice(0, 120).map(r => linha(r, ja)).join("")}</div></details>` : ""}
${ign.length ? `<details class="adv"><summary>${ign.length} linha(s) ignorada(s)</summary><ul class="ix-ign">${ign.slice(0, 40).map(i => `<li>Linha ${i.linha}: ${E(i.motivo)}</li>`).join("")}${ign.length > 40 ? `<li>…e mais ${ign.length - 40}</li>` : ""}</ul></details>` : ""}
<div class="acts sticky"><button type="button" class="btn ghost" data-ix-trocar="1">Outro arquivo</button><button type="button" class="btn" data-ix-salvar="1"${novos.length ? "" : " disabled"}>${novos.length ? `Adicionar ${novos.length} ${novos.length === 1 ? "lançamento" : "lançamentos"}` : dup ? "Tudo já está no app" : "Nada para adicionar"}</button></div>`;
  }

  function onClick(e) {
    const g = s => e.target.closest(s);
    let b;
    if (g("[data-ix-fechar]")) return fechar();
    if ((b = g("[data-ix-tag]"))) {
      const id = b.dataset.ixTag, r = S.res.registros.find(x => x.id === id);
      if (!r) return;
      const novo = CICLO[r.tipo] || "saida";
      S.ajustes.set(id, novo);
      S.res.registros = root.Extrato.reclassificar(S.res.registros, id, novo);
      const y = el.querySelector(".ix-p").scrollTop;
      desenhar();
      el.querySelector(".ix-p").scrollTop = y;
      const nb = el.querySelector(`[data-ix-tag="${CSS.escape(id)}"]`); if (nb) nb.focus();
      return;
    }
    if ((b = g("[data-ix-conv]"))) {
      if (S.conv === b.dataset.ixConv) return;
      S.conv = b.dataset.ixConv; S.venc = null; S.ajustes = new Map(); processar(); return desenhar();
    }
    if (g("[data-ix-mais]")) { S.lim += 120; return desenhar(); }
    if (g("[data-ix-trocar]")) { S.res = null; S.erro = ""; return desenhar(); }
    if ((b = g("[data-ix-salvar]")) && !b.disabled) {
      const { novos, dup } = selecao();
      const n = S.opts.salvar ? S.opts.salvar(novos) : 0;
      if (n === false || n == null) return;
      const cb = S.opts.aoSalvar;
      fechar();
      if (cb) cb(n, dup);
    }
  }
  function onChange(e) {
    const t = e.target;
    if (t.id === "ix-file") { const f = t.files && t.files[0]; t.value = ""; if (f) carregar(f); }
    else if (t.id === "ix-venc") {
      const v = root.Dados.iso(t.value);
      if (!v) return;
      S.venc = v; guardarPref({ dia: +v.slice(8, 10) }); processar(); desenhar();
    } else if (t.id === "ix-proj") { S.projetar = t.checked; desenhar(); }
  }

  root.ImportarExtrato = { abrir, fechar, aberto: () => !!el };
})(window);
