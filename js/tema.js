// Tema escuro ou claro. Carregado no <head>, antes do CSS desenhar, para não piscar.
// Sem escolha salva, segue o tema do aparelho. Escolha salva vale só neste aparelho.
(function () {
  "use strict";
  const K = "painel-do-dono:tema";
  const COR = { escuro: "#0D1530", claro: "#EDF1F7" }; // barra do navegador
  const mq = window.matchMedia ? matchMedia("(prefers-color-scheme: light)") : null;
  const salvo = () => { try { const v = localStorage.getItem(K); return v === "claro" || v === "escuro" ? v : null; } catch (e) { return null; } };
  const doAparelho = () => mq && mq.matches ? "claro" : "escuro";
  const atual = () => document.documentElement.dataset.theme === "light" ? "claro" : "escuro";

  function aplicar(t) {
    const h = document.documentElement;
    if (t === "claro") h.dataset.theme = "light"; else delete h.dataset.theme;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = COR[t];
    document.dispatchEvent(new CustomEvent("tema", { detail: t }));
  }
  function alternar() {
    const t = atual() === "claro" ? "escuro" : "claro";
    try { localStorage.setItem(K, t); } catch (e) { }
    aplicar(t);
    return t;
  }

  aplicar(salvo() || doAparelho());
  if (mq) {
    const seguir = () => { if (!salvo()) aplicar(doAparelho()); };
    if (mq.addEventListener) mq.addEventListener("change", seguir); else if (mq.addListener) mq.addListener(seguir);
  }
  window.Tema = { atual, alternar, aplicar };
})();
