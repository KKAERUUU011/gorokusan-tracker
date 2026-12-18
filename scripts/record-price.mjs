// 公開したスプレッドシート(アプリ用タブ, CSV: date,price)から終値を読み、
// prices.csv にまだない日付なら追記する。GitHub Actions から平日に何度か動かす。
// アプリ用タブは2行: 1行目が最新の終値、2行目がその前の終値。毎日16時13分の
// 「563A終値のお知らせ」が書き込む。
// 定期実行が大きく遅れても、前日終値の行で抜けた日を埋められる。
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const PRICE_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vT5QMw8ojvh1mwX7_T1rHccEqz-CdVCmTb4HQmQjQkAq7YegKtyEfqTO3aHMTaBNd0IdMVikc1e_-nB/pub?gid=1001&single=true&output=csv";
const LOG_FILE = "prices.csv";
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

async function main(){
  const res = await fetch(PRICE_CSV_URL + "&t=" + Date.now(), { cache: "no-store" });
  if(!res.ok){ console.log("シートを読めませんでした:", res.status); return; }
  const text = await res.text();
  console.log("シートの中身:", JSON.stringify(text));
  const quotes = parsePriceRows(text);
  if(!quotes.length){ console.log("日付か株価が空でした。記録しません。"); return; }
  const today = jstNow().toISOString().slice(0,10);
  let log = existsSync(LOG_FILE) ? readFileSync(LOG_FILE, "utf8") : "date,price\n";
  const [header, ...body] = log.trim().split(/\r?\n/);
  const byDate = new Map(body.filter(Boolean).map(l => [l.split(",")[0], l]));
  let added = 0;
  for(const q of quotes){
    if(q.date > today){ console.log("未来の日付なので記録しません:", q.date); continue; }
    if(byDate.has(q.date)){ console.log("記録済み:", q.date); continue; }
    byDate.set(q.date, `${q.date},${q.price}`);
    console.log("追記しました:", q.date, q.price);
    added++;
  }
  if(!added) return;
  const sorted = [...byDate.keys()].sort().map(k => byDate.get(k));
  writeFileSync(LOG_FILE, [header || "date,price", ...sorted].join("\n") + "\n");
}

if(import.meta.url === `file://${process.argv[1]}`) main();
