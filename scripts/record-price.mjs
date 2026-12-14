// 公開したスプレッドシート(アプリ用タブ, CSV: date,price)から最新の終値を読み、
// prices.csv にまだない日付なら1行追記する。GitHub Actions から平日の夕方に動かす。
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

export function parsePriceCsv(text, now){
  const lines = (text || "").trim().split(/\r?\n/);
  if(lines.length < 2) return null;
  const unq = (c)=> (c || "").replace(/^"|"$/g, "").replace(/""/g, '"').trim();
  const row = lines[1].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(unq);
  const date = parseQuoteDate(row[0], now);
  const price = parseFloat((row[1] || "").replace(/[¥,円\s]/g, ""));
  if(!date || !(price > 0)) return null;
  return { date, price };
}

async function main(){
  const res = await fetch(PRICE_CSV_URL + "&t=" + Date.now(), { cache: "no-store" });
  if(!res.ok){ console.log("シートを読めませんでした:", res.status); return; }
  const q = parsePriceCsv(await res.text());
  if(!q){ console.log("日付か株価が空でした。記録しません。"); return; }
  const today = jstNow().toISOString().slice(0,10);
  if(q.date > today){ console.log("未来の日付なので記録しません:", q.date); return; }
  let log = existsSync(LOG_FILE) ? readFileSync(LOG_FILE, "utf8") : "date,price\n";
  if(!log.endsWith("\n")) log += "\n";
  if(log.split("\n").some(l => l.startsWith(q.date + ","))){ console.log("記録済み:", q.date); return; }
  writeFileSync(LOG_FILE, log + `${q.date},${q.price}\n`);
  console.log("追記しました:", q.date, q.price);
}

if(import.meta.url === `file://${process.argv[1]}`) main();
