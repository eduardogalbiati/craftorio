// O motor das regras da importação (regras.json): o mesmo arquivo é lido pelo mockup, pelo mapa de decisões e
// pela conferência (tools/confere-regras.js). Puro: não lê arquivo nem tela, não chama modelo.
// - vale(se, fatos, respostas): um `se` (condições ligadas por E; chave com @ = resposta de pergunta anterior);
// - passo(q, fatos, resp, dadas): uma pergunta; avaliar(R, fatos, dadas): todas, em ordem, cada uma com { aparece, perguntada (tem tela
//   própria na importação; senão vem preenchida e é vista em "Tudo certo?"), regra (o índice da que ganhou), recomenda,
//   porque, leu (as chaves que a regra leu), visiveis (as opções mostradas), valor (a resposta dada, se ainda é
//   mostrada; senão a recomendada), dada }; as perguntas seguintes leem `valor`;
// - com(x, fatos, resp): a pergunta ou a opção com o texto da primeira `variantes` que vale;
// - jeito(R, fatos, resp): o nome técnico do jeito de trabalhar (regras.json `jeitos`), com o índice da regra;
// - plural(resp): o [singular|plural] dos textos segue a resposta de `como`;
// - texto(s, dados, plural): troca {chave} pelos dados do projeto e [singular|plural];
// - caminho(R, fatos, dadas, { sobra, vazio }): as telas que a pessoa atravessa, na ordem;
// - impossivel(R, fatos): a primeira combinação que não acontece num projeto real, ou null.
(function (root) {
  const lista = (v) => (Array.isArray(v) ? v : [v]);
  const vale = (se, fatos, resp) => Object.entries(se || {}).every(([k, v]) => lista(v).includes(k[0] === '@' ? resp[k.slice(1)] : fatos[k]));

  // uma pergunta, dadas as respostas das anteriores (`resp`)
  function passo(q, fatos, resp, dadas = {}) {
    const i = q.regras.findIndex((r) => vale(r.se, fatos, resp));
    const regra = q.regras[i];
    const visiveis = q.opcoes.filter((o) => vale(o.aparece, fatos, resp) && !(regra.esconde || []).includes(o.id)).map((o) => o.id);
    const aparece = vale(q.aparece, fatos, resp);
    const perguntada = aparece && !!q.pergunta && !(q.menosSe || []).some((se) => vale(se, fatos, resp));
    const dada = aparece && dadas[q.id] != null && visiveis.includes(dadas[q.id]);
    return { aparece, perguntada, regra: i, recomenda: regra.recomenda, porque: regra.porque, leu: Object.keys(regra.se || {}), visiveis, valor: dada ? dadas[q.id] : regra.recomenda, dada };
  }
  function avaliar(R, fatos, dadas = {}) {
    const resp = {}; const out = {};
    for (const q of R.perguntas) { out[q.id] = passo(q, fatos, resp, dadas); resp[q.id] = out[q.id].valor; }
    return out;
  }
  const com = (x, fatos, resp) => { const v = (x.variantes || []).find((y) => vale(y.se, fatos, resp)); if (!v) return x; const { se, ...troca } = v; return { ...x, ...troca }; };
  function jeito(R, fatos, resp) { const i = R.jeitos.regras.findIndex((r) => vale(r.se, fatos, resp)); return { regra: i, ...R.jeitos.regras[i] }; }
  const plural = (resp) => resp.como === 'time';

  const texto = (s, dados = {}, varios = false) => String(s == null ? '' : s)
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, (m, um, muitos) => (varios ? muitos : um))
    .replace(/\{(\w+)\}/g, (m, k) => (dados[k] != null ? dados[k] : m));

  // as telas, na ordem em que são perguntadas (a ordem das regras é outra: é a de quem lê a resposta de quem)
  const TELAS = [['como', 'como'], ['ambiente', 'ambiente'], ['quando', 'versao'], ['decide', 'decide']];
  function caminho(R, fatos, dadas = {}, { sobra = false, vazio = false } = {}) {
    const a = avaliar(R, fatos, dadas);
    const meio = TELAS.filter(([q]) => a[q].perguntada).map(([, t]) => t);
    return ['escolher', ...(vazio ? ['nome'] : [...(a.fonte.perguntada || fatos.pasta === 'sem-remoto' ? ['pasta'] : []), 'lendo', 'entendi']), ...meio, ...(sobra ? ['pergunta'] : []), 'resumo'];
  }
  // os cliques: um por tela (escolher o projeto, "Continuar" no fim da leitura, cada resposta, "Ativar projeto")
  const cliques = (telas) => telas.length;

  const impossivel = (R, fatos) => (R.impossivel || []).find((x) => vale(x.se, fatos, {})) || null;

  const api = { avaliar, caminho, cliques, com, impossivel, jeito, passo, plural, texto, vale, TELAS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Motor = api;
})(typeof window !== 'undefined' ? window : globalThis);
