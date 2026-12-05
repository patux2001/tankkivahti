import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cheerio from "cheerio";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const SOURCE = "https://polttoaine.net/index.php?kaupunki=Sein%C3%A4joki&sort=95";
const MIME = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"application/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".webmanifest":"application/manifest+json; charset=utf-8", ".svg":"image/svg+xml" };

function parseRows(html) {
  const $ = cheerio.load(html);
  const stations = [];
  $("tr").each((_, tr) => {
    const cells = $(tr).find("td").map((__, td) => $(td).text().replace(/\\s+/g," ").trim()).get();
    if (cells.length < 3) return;
    const all = cells.join(" ");
    const dateMatch = all.match(/\\b\\d{1,2}\\.\\d{2}\\.\\b/);
    const nums = [...all.matchAll(/(?:^|\\s)(\\d[.,]\\d{3})(?=\\s|$)/g)].map(m=>Number(m[1].replace(",",".")));
    const name = cells.find(c=>/ABC|Neste|St1|Shell|SEO|Teboil|M[, ]?arket|K-Market|Motonet|Tokmanni/i.test(c));
    if (!name || nums.length < 2 || /keskihinnat|halvin|kallein/i.test(name)) return;
    const p = nums.slice(-3);
    stations.push({name,date:dateMatch?.[0]||null,e10:p[0]??null,e98:p[1]??null,diesel:p[2]??null});
  });
  const seen = new Set();
  return stations.filter(s=>{const k=s.name.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;});
}
async function getPrices() {
  const response = await fetch(SOURCE,{headers:{"User-Agent":"TankkiVahti/1.0"},signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new Error("Hintalähde vastasi: "+response.status);
  const stations = parseRows(await response.text());
  if(!stations.length) throw new Error("Hintasivun rakennetta ei voitu lukea. Tarkista lähdesivu.");
  return {city:"Seinäjoki",source:"Polttoaine.net",sourceUrl:SOURCE,fetchedAt:new Date().toISOString(),stations};
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://"+req.headers.host);
  if(url.pathname==="/api/prices"){
    try{const data=await getPrices();res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=300"});res.end(JSON.stringify(data));}
    catch(error){res.writeHead(502,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify({error:"Hintatietojen hakeminen epäonnistui.",detail:error.message,sourceUrl:SOURCE}));}
    return;
  }
  if(url.pathname==="/api/health"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:true,app:"TankkiVahti"}));return;}
  const requested=url.pathname==="/" ? "/index.html" : url.pathname;
  const file=path.join(__dirname,"public",path.normalize(requested).replace(/^([.][.]\\/)+/,""));
  try{const body=await readFile(file);res.writeHead(200,{"Content-Type":MIME[path.extname(file)]||"application/octet-stream"});res.end(body);}
  catch{res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"});res.end("Not found");}
});
server.listen(PORT,()=>console.log("TankkiVahti käynnissä portissa "+PORT));