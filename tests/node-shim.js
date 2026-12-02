// Roda os testes do Node (node:test + assert/strict) no navegador, para quem não tem Node.
// Abra tests/rodar.html por um servidor local (python -m http.server 5500).
(function () {
  const casos = [];
  const igual = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => igual(a[k], b[k]));
  };
  const falha = (m, a, b) => { const e = new Error(m + "\n  obtido:   " + JSON.stringify(a) + "\n  esperado: " + JSON.stringify(b)); throw e; };
  const assert = {
    equal: (a, b) => { if (!Object.is(a, b)) falha("equal", a, b); },
    notEqual: (a, b) => { if (Object.is(a, b)) falha("notEqual", a, b); },
    deepEqual: (a, b) => { if (!igual(a, b)) falha("deepEqual", a, b); },
    ok: (v, m) => { if (!v) falha(m || "ok", v, true); },
    match: (s, re) => { if (!re.test(s)) falha("match", s, String(re)); }
  };
  const mods = { "node:test": (n, f) => casos.push([n, f]), "node:assert/strict": assert, "node:assert": assert,
    "../js/dados.js": window.Dados, "../js/extrato.js": window.Extrato };
  const require = n => { if (!(n in mods)) throw new Error("módulo desconhecido: " + n); return mods[n]; };
  window.rodarTestes = async arquivos => {
    const out = document.getElementById("out"); let ok = 0, ruim = 0, txt = "";
    for (const a of arquivos) {
      casos.length = 0;
      new Function("require", await (await fetch(a, { cache: "no-store" })).text())(require);
      txt += "# " + a + "\n";
      for (const [n, f] of casos) {
        try { await f(); ok++; txt += "  ✔ " + n + "\n"; } catch (e) { ruim++; txt += "  ✖ " + n + "\n    " + e.message.replace(/\n/g, "\n    ") + "\n"; }
      }
    }
    txt = `${ruim ? "FALHOU" : "OK"}: ${ok} passaram, ${ruim} falharam\n\n` + txt;
    out.textContent = txt; document.title = (ruim ? "✖ " : "✔ ") + ok + "/" + (ok + ruim);
    window.resultado = { ok, ruim };
  };
})();
