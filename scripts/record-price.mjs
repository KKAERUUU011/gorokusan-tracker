// 公開したスプレッドシート(アプリ用タブ, CSV: date,price)から終値を読み、
// prices.csv にまだない日付なら追記する。GitHub Actions から平日に何度か動かす。
// アプリ用タブは2行: 1行目が最新の終値、2行目がその前の終値。毎日16時13分の
// 「563A終値のお知らせ」が書き込む。
// 定期実行が大きく遅れても、前日終値の行で抜けた日を埋められる。
// 同じタブの nav_date / nav 列(D・E列)には、Global X が公表する基準価額
// (100口あたり、例 93,573)を書いておく。1口あたりにして nav.csv に追記する。
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const PRICE_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vT5QMw8ojvh1mwX7_T1rHccEqz-CdVCmTb4HQmQjQkAq7YegKtyEfqTO3aHMTaBNd0IdMVikc1e_-nB/pub?gid=1001&single=true&output=csv";
const LOG_FILE = "prices.csv";
const NAV_FILE = "nav.csv";
const MONTHS = { Jan:1, Feb:2, Mar:3, Apr:4, May:5, Jun:6, Jul:7, Aug:8, Sep:9, Oct:10, Nov:11, Dec:12 };

function jstNow(){ return new Date(Date.now() + 9*3600*1000); }

export function parseQuoteDate(text, now = jstNow()){
  const m = /([A-Z][a-z]{2})\s+(\d{1,2}),/.exec(text || "");
  if(!m || !MONTHS[m[1]]) return null;
  const month = MONTHS[m[1]], day = Number(m[2]);
  let year = now.getUTCFullYear();
  if(month > now.getUTCMonth() + 1) year -= 1;
  return `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}

export function parsePriceRows(text, now){
  const lines = (text || "").trim().split(/\r?\n/);
  const unq = (c)=> (c || "").replace(/^"|"$/g, "").replace(/""/g, '"').trim();
  const rows = [];
  for(const line of lines.slice(1)){
    const row = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(unq);
    const date = parseQuoteDate(row[0], now);
    const price = parseFloat((row[1] || "").replace(/[¥,円\s]/g, ""));
    if(date && price > 0) rows.push({ date, price });
  }
  return rows;
}

// 1行目だけを読む(アプリと同じ読み方)
export function parsePriceCsv(text, now){
  return parsePriceRows(text, now)[0] || null;
}

function splitCsvLine(line){
  const unq = (c)=> (c || "").replace(/^"|"$/g, "").replace(/""/g, '"').trim();
  return line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(unq);
}

// "2026/12/21" "2026-12-21" "12/21/2026" を YYYY-MM-DD にする
export function parseNavDate(text){
  const t = (text || "").trim();
  let m = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(t);
  if(m) return `${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if(m) return `${m[3]}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}`;
  return null;
}

// nav_date / nav の列から、日付と1口あたりの基準価額を読む
export function parseNavRows(text){
  const lines = (text || "").trim().split(/\r?\n/);
  if(lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map(h => h.toLowerCase());
  const di = header.indexOf("nav_date"), vi = header.indexOf("nav");
  if(di < 0 || vi < 0) return [];
  const rows = [];
  for(const line of lines.slice(1)){
    const row = splitCsvLine(line);
    const date = parseNavDate(row[di]);
    const per100 = parseFloat((row[vi] || "").replace(/[¥,円\s]/g, ""));
    if(date && per100 > 0) rows.push({ date, nav: Math.round(per100) / 100 });
  }
  return rows;
}

function appendRows(file, defaultHeader, rows, toLine, today){
  let log = existsSync(file) ? readFileSync(file, "utf8") : defaultHeader + "\n";
  const [header, ...body] = log.trim().split(/\r?\n/);
  const byDate = new Map(body.filter(Boolean).map(l => [l.split(",")[0], l]));
  let added = 0;
  for(const r of rows){
    if(r.date > today){ console.log(file, "未来の日付なので記録しません:", r.date); continue; }
    if(byDate.has(r.date)){ console.log(file, "記録済み:", r.date); continue; }
    byDate.set(r.date, toLine(r));
    console.log(file, "追記しました:", toLine(r));
    added++;
  }
  if(!added) return 0;
  const sorted = [...byDate.keys()].sort().map(k => byDate.get(k));
  writeFileSync(file, [header || defaultHeader, ...sorted].join("\n") + "\n");
  return added;
}

async function main(){
  const res = await fetch(PRICE_CSV_URL + "&t=" + Date.now(), { cache: "no-store" });
  if(!res.ok){ console.log("シートを読めませんでした:", res.status); return; }
  const text = await res.text();
  console.log("シートの中身:", JSON.stringify(text));
  const today = jstNow().toISOString().slice(0,10);
  const quotes = parsePriceRows(text);
  if(!quotes.length) console.log("日付か株価が空でした。終値は記録しません。");
  else appendRows(LOG_FILE, "date,price", quotes, q => `${q.date},${q.price}`, today);
  const navs = parseNavRows(text);
  if(!navs.length) console.log("基準価額が空でした。基準価額は記録しません。");
  else appendRows(NAV_FILE, "date,nav", navs, n => `${n.date},${n.nav}`, today);
}

if(import.meta.url === `file://${process.argv[1]}`) main();
