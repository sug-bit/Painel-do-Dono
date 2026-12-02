// Rodar com: node --test tests/   (ou abrir tests/rodar.html no navegador)
// Arquivos de exemplo inventados, no formato do Nubank, sem dados pessoais.
const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../js/extrato.js");
const HOJE = "2026-11-14";

const FATURA = [
  "date,category,title,amount",
  "2026-10-28,restaurante,Padaria Pão Bom,23.50",
  "2026-10-28,restaurante,Padaria Pão Bom,23.50",          // dois cafés iguais no mesmo dia
  "2026-10-30,supermercado,Mercado Bom Preço,312.90",
  "2026-11-01,eletrônicos,Loja Tech - Parcela 2/10,250.00",
  "2026-11-02,,Pagamento recebido,-1200.00",
  "2026-11-03,,Estorno - Mercado Bom Preço,-12.90",
  "2026-11-03,restaurante,Padaria Pão Bom,23.50",
  "2026-11-04,,Crédito de antecipação Loja Tech,-50.00"
].join("\n");

const CONTA = [
  "Data,Valor,Identificador,Descrição",
  "01/11/2026,5200.00,a1,Transferência recebida pelo Pix - EMPRESA X LTDA - 12.345.678/0001-90 - BANCO Y",
  "03/11/2026,-1200.00,a2,Pagamento de fatura",
  "04/11/2026,-500.00,a3,Aplicação RDB",
  "05/11/2026,-89.90,a4,Compra no débito - FARMACIA SAO JOAO",
  "06/11/2026,200.00,a5,Resgate RDB",
  "07/11/2026,-1800.00,a6,Transferência enviada pelo Pix - IMOBILIARIA LAR - •••.123.456-•• - BANCO Z",
  "08/11/2026,15.00,a7,Estorno - Compra no débito",
  "31/02/2026,-10,a8,Data errada",
  "09/11/2026,abc,a9,Valor ruim",
  "10/11/2026,0,a10,Zero",
  "11/11/2026,-5,a11,"
].join("\n");

const por = (regs, desc) => regs.filter(r => !r.projetada && r.descricao === desc);

test("fatura: sinal pelo cabeçalho, tipos e vencimento", () => {
  const r = X.ler(FATURA, { hoje: HOJE });
  assert.equal(r.fonte, "cartao");
  assert.equal(r.vencimento, "2026-11-10");                       // 1º dia 10 depois da última compra
  const regs = r.registros.filter(x => !x.projetada);
  assert.equal(regs.length, 8);
  assert.equal(por(regs, "Pagamento recebido")[0].tipo, "neutro"); // não é desconto nem renda
  assert.equal(por(regs, "Estorno · Mercado Bom Preço")[0].tipo, "desconto");
  assert.equal(por(regs, "Crédito de antecipação Loja Tech")[0].kind, "antecipacao");
  const padaria = por(regs, "Padaria Pão Bom");
  assert.equal(padaria.length, 3);
  assert.ok(padaria.every(x => x.tipo === "saida" && x.categoria === "Restaurante"));
  assert.ok(regs.every(x => x.data === "2026-11-10"));             // compras entram no mês do vencimento
  assert.equal(padaria[0].dataOriginal, "2026-10-28");
  assert.equal(padaria[0].status, "pago");                          // fatura já venceu
  assert.equal(X.ler(FATURA, { hoje: "2026-11-05" }).registros[0].status, "aberto");
});

test("parcelas: formatos aceitos e trecho removido da descrição", () => {
  assert.deepEqual(X.lerParcela("Loja Tech - Parcela 2/10"), { atual: 2, total: 10, faltam: 8, descricao: "Loja Tech" });
  assert.equal(X.lerParcela("MAGAZINE PARC 02/10").atual, 2);
  assert.equal(X.lerParcela("Geladeira (3/12)").descricao, "Geladeira");
  assert.equal(X.lerParcela("Curso parcela 4 de 6").total, 6);
  assert.equal(X.lerParcela("Promo (12/10)"), null);                // parcela maior que o total: não é parcela
  assert.equal(X.lerParcela("Mercado"), null);
});

test("parcelas futuras: projeção mês a mês, em aberto, fora do gasto do mês", () => {
  const r = X.ler(FATURA, { hoje: HOJE, projetar: true });
  const fut = r.registros.filter(x => x.projetada);
  assert.equal(fut.length, 8);
  assert.deepEqual(fut.map(x => x.parcela.atual), [3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(fut[0].data, "2026-12-10");
  assert.equal(fut[7].data, "2027-07-10");
  assert.ok(fut.every(x => x.status === "aberto" && x.descricao === "Loja Tech"));
  assert.equal(X.ler(FATURA, { hoje: HOJE, projetar: false }).registros.filter(x => x.projetada).length, 0);
  const s = X.resumo(r.registros);
  assert.equal(s.aVencer, 2000);
  assert.equal(s.saidas, 633.4);                                   // sem as parcelas futuras
});

test("ids estáveis: reimportar não duplica e a fatura seguinte reconhece a parcela projetada", () => {
  const a = X.ler(FATURA, { hoje: HOJE }).registros.map(x => x.id);
  const b = X.ler(FATURA, { hoje: HOJE }).registros.map(x => x.id);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, a.length);                         // os dois cafés iguais têm ids diferentes
  const proj = X.ler(FATURA, { hoje: HOJE }).registros.find(x => x.projetada && x.parcela.atual === 3);
  const dez = X.ler("date,category,title,amount\n2026-11-01,eletrônicos,Loja Tech - Parcela 3/10,250.00", { hoje: HOJE, vencimento: "2026-12-10" });
  assert.equal(dez.registros[0].id, proj.id);
});

test("conta: entradas, saídas, fatura e investimento fora das contas, descrição limpa", () => {
  const r = X.ler(CONTA, { hoje: HOJE });
  assert.equal(r.fonte, "conta");
  const regs = r.registros;
  const byId = Object.fromEntries(regs.map(x => [x.id, x]));
  assert.equal(byId.ba1.tipo, "entrada");
  assert.equal(byId.ba1.descricao, "Pix recebido · Empresa X Ltda");  // CNPJ e banco somem
  assert.equal(byId.ba2.kind, "pagamento-fatura");
  assert.equal(byId.ba2.tipo, "neutro");
  assert.equal(byId.ba3.kind, "aplicacao");
  assert.equal(byId.ba5.kind, "resgate");
  assert.equal(byId.ba4.categoria, "Saúde");
  assert.equal(byId.ba6.descricao, "Pix enviado · Imobiliaria Lar");  // CPF mascarado some
  assert.equal(byId.ba6.categoria, "Moradia");
  assert.equal(byId.ba7.tipo, "desconto");
  assert.ok(regs.every(x => x.status === "pago" && x.data.startsWith("2026-11")));
});

test("validação: data, valor, zero e descrição vazia vão para o relatório", () => {
  const r = X.ler(CONTA, { hoje: HOJE });
  const ign = r.relatorio.ignoradas;
  assert.equal(ign.length, 4);
  assert.deepEqual(ign.map(i => i.linha), [9, 10, 11, 12]);
  assert.match(ign[0].motivo, /data inválida/);
  assert.match(ign[1].motivo, /valor inválido/);
  assert.match(ign[2].motivo, /zero/);
  assert.match(ign[3].motivo, /sem descrição/);
  assert.match(X.ler("a,b\n1,2").erro, /Não reconheci/);
});

test("resumo: descontos abatem o gasto e neutro fica de fora", () => {
  const c = X.resumo(X.ler(CONTA, { hoje: HOJE }).registros);
  assert.deepEqual(c, { entradas: 5200, saidas: 1889.9, descontos: 15, gasto: 1874.9, sobra: 3325.1, aVencer: 0, guardado: 300, pagamentosFatura: 1200 });
  const f = X.resumo(X.ler(FATURA, { hoje: HOJE }).registros);
  assert.equal(f.descontos, 62.9);
  assert.equal(f.gasto, 570.5);
  assert.equal(f.entradas, 0);                                     // crédito no cartão nunca é renda
  assert.equal(f.pagamentosFatura, 1200);
});

test("débito e crédito em colunas separadas, ponto e vírgula e valor brasileiro", () => {
  const r = X.ler("Data;Histórico;Débito;Crédito\n01/11/2026;SALARIO EMPRESA;;3.500,00\n02/11/2026;SUPERMERCADO X;150,30;", { hoje: HOJE });
  assert.equal(r.fonte, "conta");
  assert.equal(r.registros[0].tipo, "entrada");
  assert.equal(r.registros[0].valor, 3500);
  assert.equal(r.registros[0].categoria, "Salário");
  assert.equal(r.registros[1].tipo, "saida");
  assert.equal(r.registros[1].valor, 150.3);
  assert.equal(r.registros[1].categoria, "Mercado");
});

test("sem cabeçalho de banco conhecido: heurística e convenção forçada", () => {
  const csv = "Data,Descrição,Valor\n01/11/2026,Mercado,100\n02/11/2026,Farmácia,30";
  assert.equal(X.ler(csv, { hoje: HOJE }).fonte, "cartao");         // nenhum valor negativo
  const conta = X.ler(csv, { hoje: HOJE, convencao: "conta" });
  assert.equal(conta.fonte, "conta");
  assert.equal(conta.detectada, "cartao");
  assert.ok(conta.registros.every(x => x.tipo === "entrada"));
  const misto = "Data,Descrição,Valor\n01/11/2026,Salário,3000\n02/11/2026,Mercado,-100";
  assert.equal(X.ler(misto, { hoje: HOJE }).fonte, "conta");
});

test("correção por toque leva junto as parcelas futuras", () => {
  const regs = X.ler(FATURA, { hoje: HOJE }).registros;
  const pai = regs.find(x => x.parcela && !x.projetada);
  const novo = X.reclassificar(regs, pai.id, "neutro");
  assert.ok(novo.filter(x => x.id === pai.id || x.pai === pai.id).every(x => x.tipo === "neutro" && x.corrigido));
  assert.equal(X.resumo(novo).aVencer, 0);
  assert.equal(regs.find(x => x.id === pai.id).tipo, "saida");     // não altera o original
});

test("pareceExtrato reconhece CSV de banco e não planilhas comuns", () => {
  const D = require("../js/dados.js");
  assert.equal(X.pareceExtrato(D.parseCSV(FATURA)), true);
  assert.equal(X.pareceExtrato(D.parseCSV(CONTA)), true);
  assert.equal(X.pareceExtrato([["ID", "Tipo", "Cliente", "Valor", "Vencimento"]]), false);
});
