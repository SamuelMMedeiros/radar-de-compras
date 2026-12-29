// Testa a contagem anônima (funções puras, sem Blobs).
import { dadosVazios, aplicarEvento, resumir, normalizarOrigem } from '../netlify/functions/contagem.mjs';
let ok=0,fail=0; const t=(n,c)=>{c?ok++:fail++;console.log((c?'OK  ':'FAIL')+' '+n);};
t('origem válida', normalizarOrigem(' Compartilhar ')==='compartilhar');
t('origem com dado pessoal vira direto', normalizarOrigem('maria@exemplo.com')==='direto');
t('origem vazia vira direto', normalizarOrigem('')==='direto' && normalizarOrigem(null)==='direto');
let d=dadosVazios();
d=aplicarEvento(d,{acao:'copiar',origem:'compartilhar'},'2026-12-29');
d=aplicarEvento(d,{acao:'copiar',origem:'direto'},'2026-12-29');
d=aplicarEvento(d,{acao:'lembrar',origem:'compartilhar'},'2026-12-29');
const r=resumir(d);
t('totais', r.total.copiar===2 && r.total.lembrar===1);
t('por origem', r.origens.compartilhar.copiar===1 && r.origens.compartilhar.lembrar===1 && r.origens.direto.copiar===1);
t('por dia', r.dias.length===1 && r.dias[0].dia==='2026-12-29');
t('sem campo por pessoa', !JSON.stringify(r).match(/vid|ip|cookie|cupom|loja/i));
// teto de origens
let d2=dadosVazios();
for(let i=0;i<150;i++) d2=aplicarEvento(d2,{acao:'copiar',origem:'origem-'+i},'2026-12-29');
t('teto de origens (100 + direto)', Object.keys(d2.origens).length<=101 && d2.total.copiar===150);
console.log(`\n${ok} ok, ${fail} fail`); process.exit(fail?1:0);
