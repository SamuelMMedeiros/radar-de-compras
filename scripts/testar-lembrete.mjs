// Extrai o bloco de lembrete do app.js e testa com stubs mínimos.
import fs from 'fs';
const src = fs.readFileSync(new URL('../assets/js/app.js', import.meta.url),'utf8');
const ini = src.indexOf('var ICONE_SINO');
const fim = src.indexOf('/* ---------- condição de uso');
if (ini<0||fim<0) throw new Error('bloco não achado');
const bloco = src.slice(ini,fim);
const stubs = `
function texto(v){return typeof v==='string'?v.trim():'';}
function formatarData(v){var m=/^(\\d{4})-(\\d{2})-(\\d{2})/.exec(texto(v));return m?m[3]+'/'+m[2]+'/'+m[1]:'';}
function normalizar(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');}
function esc(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
let HOJE='2026-12-29';
function diasAteValidade(c){var m=/^(\\d{4})-(\\d{2})-(\\d{2})/.exec(texto(c&&c.validade));if(!m)return null;var v=Date.UTC(+m[1],+m[2]-1,+m[3]);var h=HOJE.split('-');return Math.round((v-Date.UTC(+h[0],+h[1]-1,+h[2]))/86400000);}
function statusEfetivo(c){var d=diasAteValidade(c);return d!==null&&d<0?'expirado':c.status;}
function destinoCupom(loja,c){return {url:c.url_destino||loja.url||''};}
function toast(m){globalThis.__toast=m;}
`;
const api = new Function(stubs+bloco+'; return {montarIcsCupom,urlGoogleAgendaCupom,lembreteCupomHTML,alarmeValidadeMs,setHoje:(h)=>{HOJE=h;}};')();
let ok=0,fail=0; const t=(nome,cond,extra='')=>{cond?ok++:fail++;console.log((cond?'OK  ':'FAIL')+' '+nome+(extra?' :: '+extra:''));};
// agora: 29/12/2026 10h BRT = 13h UTC
const agora = Date.UTC(2026,11,29,13,0);
const base={loja:'Renner',titulo:'20% OFF; teste, com vírgula',codigo:'QUERO30',desconto:'20%',validade:'2026-12-31',candidato:false,url:'https://www.lojasrenner.com.br/'};
let ics=api.montarIcsCupom(base,agora);
console.log(ics);
t('DTSTART fim 31/12 23:59 BRT', ics.includes('DTSTART:20270101T025900Z'));
t('alarme véspera 30/12 19h BRT (1739min)', ics.includes('TRIGGER:-PT1739M'));
t('escape ; e ,', ics.includes('20% OFF\\; teste\\, com vírgula'));
t('linhas <=75 octetos', ics.split('\r\n').every(l=>new TextEncoder().encode(l).length<=75));
let g=api.urlGoogleAgendaCupom(base,agora);
t('google dates véspera 19h BRT', decodeURIComponent(g).includes('dates=20261230T220000Z/20261230T221500Z'), g);
// vence hoje
let hoje={...base,validade:'2026-12-29'};
ics=api.montarIcsCupom(hoje,agora);
t('vence hoje: alarme 2h antes fim', ics.includes('TRIGGER:-PT120M')&&ics.includes('DTSTART:20261230T025900Z'));
// vence amanhã mas já passou 19h de hoje (20h BRT=23h UTC)
let amanha={...base,validade:'2026-12-30'};
let alarme=api.alarmeValidadeMs(amanha,Date.UTC(2026,11,29,23,0));
t('véspera passada: alarme quase já', alarme===Date.UTC(2026,11,29,23,1), new Date(alarme).toISOString());
// expirado / sem validade
t('expirado sem ics', api.montarIcsCupom({...base,validade:'2026-12-28'},agora)===null);
t('sem validade sem botão', api.lembreteCupomHTML({nome:'X',url:''},{titulo:'T',codigo:'A',validade:null,status:'confirmado'})==='');
let html=api.lembreteCupomHTML({nome:'Renner',url:'https://www.lojasrenner.com.br/'},{titulo:'20% OFF',codigo:'QUERO30',desconto:'20%',validade:'2026-12-31',status:'candidato'});
t('botão+google no HTML', html.includes('Lembrar antes de vencer')&&html.includes('calendar.google.com')&&html.includes('data-lembrete='));
t('JSON escapado sem aspas cruas', html.includes('data-lembrete="{&quot;'));
console.log(`\n${ok} ok, ${fail} fail`); process.exit(fail?1:0);
