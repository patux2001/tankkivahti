import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const SOURCE = "https://litrahinta.net/api/kartta.json";
const MIME = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"application/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".webmanifest":"application/manifest+json; charset=utf-8", ".svg":"image/svg+xml" };
let cache = { at:0, data:null };

function price(value) {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim().replace(",", ".");
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  // API voi palauttaa hinnan euroina (1.983) tai tuhannesosina (1983).
  const normalized = n > 10 && n <= 3500 ? n / 1000 : n;
  return normalized >= 1 && normalized <= 3.5 ? normalized : null;
}
function reportedAt(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d{10,13}$/.test(String(value))) {
    let n = Number(value); if (n < 1e12) n *= 1000;
    const d = new Date(n); return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = String(value).trim();
  const fi = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (fi) return new Date(Number(fi[3]),Number(fi[2])-1,Number(fi[1]),Number(fi[4]||0),Number(fi[5]||0)).toISOString();
  const d = new Date(s); return Number.isNaN(d.getTime()) ? s : d.toISOString();
}
async function getPrices() {
  if (cache.data && Date.now() - cache.at < 60_000) return cache.data;
  const response = await fetch(SOURCE,{headers:{"User-Agent":"TankkiVahti/1.0 (fuel price comparison)"},signal:AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error("Litrahinta vastasi: " + response.status);
  const payload = await response.json();
  const fields = payload.fields;
  if (!Array.isArray(fields) || !Array.isArray(payload.stations)) throw new Error("Litrahinnan JSON-rakenne ei vastannut odotettua.");
  const ix = Object.fromEntries(fields.map((f,i)=>[f,i]));
  const get = (row,key) => row[ix[key]];
  const stations = payload.stations.map(row => ({
    id:get(row,"id"), name:get(row,"name"), city:get(row,"city") || "",
    country:get(row,"country") || "FI", lat:Number(get(row,"lat")), lon:Number(get(row,"lon")),
    e10:price(get(row,"p95")), e98:price(get(row,"p98")), diesel:price(get(row,"pdiesel")),
    t95:reportedAt(get(row,"t95")), t98:reportedAt(get(row,"t98")), tdiesel:reportedAt(get(row,"tdiesel")),
    source:"Litrahinta.net"
  })).filter(s=>s.name && Number.isFinite(s.lat) && Number.isFinite(s.lon));
  if (!stations.length) throw new Error("Rajapinnasta ei löytynyt käyttökelpoisia asemia.");
  cache={at:Date.now(),data:{source:"Litrahinta.net",sourceUrl:SOURCE,fetchedAt:new Date().toISOString(),stations}};
  return cache.data;
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://"+req.headers.host);
  if(url.pathname==="/api/prices"){
    try{const data=await getPrices();res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=60"});res.end(JSON.stringify(data));}
    catch(error){res.writeHead(502,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify({error:"Hintojen haku Litrahinnasta epäonnistui.",detail:error.message,sourceUrl:SOURCE}));}
    return;
  }
  if(url.pathname==="/api/health"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:true,app:"TankkiVahti"}));return;}
  const requested=url.pathname==="/" ? "/index.html" : url.pathname;
  const file=path.join(__dirname,"public",path.normalize(requested).replace(/^(?:\.\.\/)+/,""));
  try{const body=await readFile(file);res.writeHead(200,{"Content-Type":MIME[path.extname(file)]||"application/octet-stream"});res.end(body);}
  catch{res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"});res.end("Not found");}
});
server.listen(PORT,()=>console.log("TankkiVahti käynnissä portissa "+PORT));