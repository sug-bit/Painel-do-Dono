// Dicas flutuantes para quem acabou de chegar. Cada passo aponta para um elemento com
// data-dica="..." (ou outro seletor). Passos sem alvo visível são pulados.
// Dicas.mostrar('inicio') mostra uma vez; Dicas.mostrar('inicio', true) mostra de novo.
(function (root) {
  "use strict";
  const K = "painel-do-dono:dicas";
  const ROTEIROS = {
    inicio: [
      { alvo: '[data-dica="sobra"]', titulo: "Sobra do mês", texto: "O que fica depois de pagar tudo que vence no mês. Verde é sobra, vermelho é falta." },
      { alvo: '[data-dica="importar"]', titulo: "Traga o extrato do banco", texto: "Envie o CSV da fatura ou do extrato. O app separa entradas, saídas, parcelas e descontos sozinho." },
      { alvo: "#app [data-pay]", titulo: "Marcar como pago", texto: "Toque no círculo quando pagar ou receber. Toque no resto da linha para editar." },
      { alvo: '[data-dica="adicionar"]', titulo: "Lançar na mão", texto: "Use o + para registrar uma conta ou um recebimento." }
    ]
  };
  const visto = () => { try { return JSON.parse(localStorage.getItem(K) || "{}") || {}; } catch (e) { return {}; } };
  const marcar = t => { try { const v = visto(); v[t] = 1; localStorage.setItem(K, JSON.stringify(v)); } catch (e) { } };
  const E = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const visivel = n => !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
  const achar = sel => [...document.querySelectorAll(sel)].find(visivel) || null;

  let A = null; // { tela, passos, i, bolha, alvo }

  function mostrar(tela, forcar) {
    fechar(false);
    const roteiro = ROTEIROS[tela];
    if (!roteiro || (!forcar && visto()[tela])) return false;
    const passos = roteiro.filter(p => achar(p.alvo));
    if (!passos.length) return false;
    const bolha = document.createElement("div");
    bolha.className = "dica";
    bolha.setAttribute("role", "dialog");
    bolha.setAttribute("aria-live", "polite");
    bolha.tabIndex = -1;
    document.body.appendChild(bolha);
    bolha.addEventListener("click", e => {
      if (e.target.closest("[data-dica-pular]")) fechar(true);
      else if (e.target.closest("[data-dica-prox]")) ir(A.i + 1);
    });
    A = { tela, passos, i: 0, bolha, alvo: null };
    addEventListener("resize", posicionar);
    addEventListener("scroll", posicionar, { passive: true });
    document.addEventListener("keydown", onKey);
    ir(0);
    return true;
  }
  function onKey(e) { if (e.key === "Escape" && A) fechar(true); }

  function ir(i) {
    if (!A) return;
    if (A.alvo) A.alvo.classList.remove("dica-alvo");
    while (i < A.passos.length && !achar(A.passos[i].alvo)) i++;
    if (i >= A.passos.length) return fechar(true);
    A.i = i;
    const p = A.passos[i], ult = i === A.passos.length - 1;
    A.alvo = achar(p.alvo);
    A.alvo.classList.add("dica-alvo");
    A.bolha.setAttribute("aria-label", p.titulo);
    A.bolha.innerHTML = `<b>${E(p.titulo)}</b><p>${E(p.texto)}</p><div class="dica-a"><small>${i + 1} de ${A.passos.length}</small>${ult ? "" : '<button type="button" class="dica-b ghost" data-dica-pular="1">Pular</button>'}<button type="button" class="dica-b" data-dica-prox="1">${ult ? "Entendi" : "Próxima"}</button></div>`;
    const r = A.alvo.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 90) A.alvo.scrollIntoView({ block: "center" });
    posicionar();
    A.bolha.querySelector("[data-dica-prox]").focus({ preventScroll: true });
  }

  function posicionar() {
    if (!A || !A.alvo) return;
    if (!A.alvo.isConnected) return fechar(false); // a tela foi redesenhada
    const r = A.alvo.getBoundingClientRect(), b = A.bolha, m = 12;
    b.style.maxWidth = Math.min(340, innerWidth - 2 * m) + "px";
    const w = b.offsetWidth, h = b.offsetHeight;
    let top = r.bottom + m;
    if (top + h > innerHeight - m && r.top - m - h > m) top = r.top - m - h;
    top = Math.max(m, Math.min(top, innerHeight - h - m));
    const left = Math.max(m, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - m));
    b.style.top = top + "px"; b.style.left = left + "px";
  }

  function fechar(concluiu) {
    if (!A) return;
    if (concluiu !== false) marcar(A.tela);
    if (A.alvo) A.alvo.classList.remove("dica-alvo");
    A.bolha.remove();
    removeEventListener("resize", posicionar);
    removeEventListener("scroll", posicionar);
    document.removeEventListener("keydown", onKey);
    A = null;
  }

  root.Dicas = { mostrar, fechar: () => fechar(false), aberta: () => !!A, ROTEIROS };
})(window);
