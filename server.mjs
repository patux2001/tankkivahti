import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cheerio from "cheerio";

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const PORT=process.env.PORT||3000;
const LITRA="https://litrahinta.net/api/kartta.json";
const POLTTO="https://polttoaine.net/index.php?t=Seina_joen_seutu";
const BENSA_CITIES=["seinajoki","lapua","alavus","ilmajoki","kurikka","kauhava","kauhajoki","kuortane","alajarvi","lappajarvi","vimpeli","evijarvi","teuva","ahtari","isokyro","laihia","vaasa"];
const CITY_COORDS={
 "seinajoki":[62.7903,22.8403],"lapua":[62.9700,23.0080],"alavus":[62.5833,23.6167],
 "ilmajoki":[62.7333,22.5667],"kurikka":[62.6167,22.4167],"kauhava":[63.1000,23.0833],
 "kauhajoki":[62.4333,22.1833],"kuortane":[62.8000,23.5000],"alajarvi":[63.0000,23.8167],
 "lappajarvi":[63.2000,23.6333],"vimpeli":[63.1667,23.8167],"evijarvi":[63.3667,23.4833],
 "teuva":[62.4833,21.7333],"ahtari":[62.5500,24.0667],"isokyro":[63.0000,22.3167],
 "laihia":[62.9833,22.0167],"vaasa":[63.0960,21.6158]
};
const MIME={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"application/javascript; charset=utf-8",".json":"application/json; charset=utf-8",".webmanifest":"application/manifest+json; charset=utf-8",".svg":"image/svg+xml"};
let cache={at:0,data:null};
const clean=s=>String(s??"").replace(/\s+/g," ").trim();
function price(v){
 if(v==null||v===""||v==="-"||v==="–")return null;
 const n=Number(String(v).replace(",",".").replace(/[^\d.]/g,""));
 return Number.isFinite(n)&&n>=1&&n<=3.5?n:null;
}
function parseTime(v){
 if(v==null||v==="")return null;
 if(typeof v==="number"||/^\\d{10,13}$/.test(String(v))){let n=Number(v);if(n<1e12)n*=1000;const d=new Date(n);return Number.isNaN(d.getTime())?null:d.toISOString();}
 const raw=String(v).trim();const iso=new Date(raw);if(!Number.isNaN(iso.getTime())&&/[T:-]/.test(raw))return iso.toISOString();
 return fiDate(raw);
}
function fiDate(v){
 const m=String(v||"").match(/(\d{1,2})\.(\d{1,2})\.(?:(\d{4})|)/);
 if(!m)return null;
 const now=new Date(),y=m[3]?Number(m[3]):(Number(m[2])>now.getMonth()+1?now.getFullYear()-1:now.getFullYear());
 return new Date(y,Number(m[2])-1,Number(m[1]),12).toISOString();
}
function relativeDate(v){
 const s=clean(v).toLowerCase(),now=Date.now();
 let m=s.match(/(\d+)\s*(minuutti|min|tunti|h|päivä|pv|viikko)/);
 if(!m)return /tänään/.test(s)?new Date(now).toISOString():/eilen/.test(s)?new Date(now-86400000).toISOString():null;
 const n=Number(m[1]),unit=m[2];
 const ms=/min/.test(unit)?60000:/tunti|^h$/.test(unit)?3600000:/päivä|pv/.test(unit)?86400000:604800000;
 return new Date(now-n*ms).toISOString();
}
function coords(city){
 const key=clean(city).toLocaleLowerCase("fi").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z]/g,"");
 const c=CITY_COORDS[key];return c?{lat:c[0],lon:c[1]}:null;
}
function inferCity(name,address,listedCity){
 const text=clean(name+" "+address).toLocaleLowerCase("fi");
 // Seinäjoen tunnistettavat kaupunginosat ja katuosoitteet ohittavat
 // virheellisesti edellisestä taulukko-osiosta periytyneen paikkakunnan.
 const seinajokiHints=["kasperi","kasperinviita","tapiolantie","hyllykallio","hyllykalliontie","tehtaantie","vapaudentie","verkatehtaankatu","kivistöntie","suupohjantie","rengastie","herr alankatu","päivölänkatu","pohjankaari","rov es","rov es".replace(/ /g,"")];
 if(seinajokiHints.some(x=>text.includes(x.replace(/ /g,""))))return "Seinäjoki";
 return listedCity;
}
function stationKey(s){
 return (clean(s.name)+"|"+clean(s.city)).toLocaleLowerCase("fi").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9|]/g,"");
}
function mergeStation(map,s){
 if(!s.name||!s.city)return;
 const key=stationKey(s),old=map.get(key);
 if(!old){map.set(key,s);return;}
 for(const f of ["e10","e98","diesel"]){
   const t=f==="e10"?"t95":f==="e98"?"t98":"tdiesel";
   if(s[f]!=null&&(!old[f]||((s[t]||"")>(old[t]||"")))){old[f]=s[f];old[t]=s[t];old.sources=[...new Set([...(old.sources||[old.source]),s.source])];}
 }
}
async function fetchText(url){
 const r=await fetch(url,{headers:{"User-Agent":"TankkiVahti/1.0 (polttoainehintojen vertailu; source attribution included)"},signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw new Error(new URL(url).hostname+" HTTP "+r.status);
 return r.text();
}
async function getLitra(map){
 const r=await fetch(LITRA,{headers:{"User-Agent":"TankkiVahti/1.0"},signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw new Error("Litrahinta HTTP "+r.status);
 const p=await r.json(),ix=Object.fromEntries((p.fields||[]).map((x,i)=>[x,i]));
 for(const row of p.stations||[]){
  const get=k=>row[ix[k]],city=clean(get("city")),c={lat:Number(get("lat")),lon:Number(get("lon"))};
  if(!Number.isFinite(c.lat)||!Number.isFinite(c.lon))continue;
  mergeStation(map,{id:get("id"),name:clean(get("name")),city,lat:c.lat,lon:c.lon,e10:price(get("p95")),e98:price(get("p98")),diesel:price(get("pdiesel")),t95:parseTime(get("t95")),t98:parseTime(get("t98")),tdiesel:parseTime(get("tdiesel")),source:"Litrahinta.net"});
 }
}
async function getPoltto(map){
 const html=await fetchText(POLTTO),$=cheerio.load(html);
 let city="";
 const cityNames=["Alajärvi","Evijärvi","Ilmajoki","Jalasjärvi","Kauhajoki","Kauhava","Kuortane","Kurikka","Lappajärvi","Lapua","Seinäjoki","Vimpeli"];
 $("tr").each((_,tr)=>{
  const row=$(tr);
  const cells=row.find("th,td").map((__,cell)=>clean($(cell).text())).get();
  const line=clean(cells.join(" "));
  if(!line)return;
  const headingText=clean(row.find("th,td").first().text());
  const found=cityNames.find(n=>{
   const escaped=n.replace(/[.*+?^\${}()|[\]\\]/g,"\\$&");
   return new RegExp("^"+escaped+"$", "i").test(headingText) ||
          new RegExp("^"+escaped+"\\s*$","i").test(line);
  });
  if(found){city=found;return;}
  if(/ei voimassa olevia hintatietoja/i.test(line))return;
  const d=line.match(/(\d{1,2}\.\d{2}\.)/);
  const nums=[...line.matchAll(/(?:^|\s)(\d[.,]\d{3})(?=\s|$)/g)].map(m=>price(m[1]));
  if(!city||!d||nums.length<3)return;
  const c=coords(city);if(!c)return;
  const name=line.replace(d[0],"").replace(/(?:^|\s)\d[.,]\d{3}(?=\s|$)/g," ").replace(/\s+/g," ").trim();
  if(!name)return;
  const dt=fiDate(d[0]);
  mergeStation(map,{name,city,...c,e10:nums[0],e98:nums[1],diesel:nums[2],t95:dt,t98:dt,tdiesel:dt,source:"Polttoaine.net"});
 });
}
async function getBensaCity(slug){
 const html=await fetchText("https://www.bensanhinta.fi/bensan-hinta/"+slug+"/"),$=cheerio.load(html);
 const h=$("h1").first().text().match(/Lapua|Seinäjoki|Alavus|Ilmajoki|Kurikka|Kauhava|Kauhajoki|Kuortane|Alajärvi|Lappajärvi|Vimpeli|Evijärvi|Teuva|Ähtäri|Isokyrö|Laihia|Vaasa/i);
 const city=h? h[0] : slug;
 const c=coords(city);if(!c)return [];
 const out=[];
 $("tr").each((_,tr)=>{
  const cells=$(tr).find("td").map((__,td)=>clean($(td).text())).get();
  if(cells.length<4)return;
  let name=cells[0];if(!name||/asema/i.test(name))return;\n  const stationCity=inferCity(name,clean($(tr).text()),city);\n  const c=coords(stationCity);if(!c)return;
  const vals=cells.slice(1).map(price);
  const full=clean($(tr).text());
  const rel=full.match(/(\d+\s*(?:minuuttia|min|tuntia|h|päivää|pv|viikkoa)\s*sitten|eilen|tänään)/i);
  if(!vals.some(v=>v!=null))return;
  const dt=relativeDate(rel?.[0]);
  out.push({name,city:stationCity,...c,e10:vals[0]??null,e98:vals[1]??null,diesel:vals[2]??null,t95:dt,t98:dt,tdiesel:dt,source:"Bensanhinta.fi"});
 });
 return out;
}
async function getPrices(){
 if(cache.data&&Date.now()-cache.at<180000)return cache.data;
 const map=new Map(),errors=[];
 const tasks=[getLitra(map).catch(e=>errors.push(e.message)),getPoltto(map).catch(e=>errors.push(e.message))];
 const base=await Promise.all(tasks);
 const bensa=[];
 for(let i=0;i<BENSA_CITIES.length;i+=4){
  const batch=await Promise.all(BENSA_CITIES.slice(i,i+4).map(slug=>getBensaCity(slug).catch(e=>{errors.push("Bensanhinta/"+slug+": "+e.message);return []})));
  bensa.push(...batch);
 }
 for(const group of bensa)for(const s of group)mergeStation(map,s);
 const stations=[...map.values()].filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon));
 if(!stations.length)throw new Error("Yksikään hintalähde ei palauttanut asemia. "+errors.join("; "));
 const counts={litrahinta:stations.filter(s=>(s.sources||[s.source]).includes("Litrahinta.net")).length,polttoaineNet:stations.filter(s=>(s.sources||[s.source]).includes("Polttoaine.net")).length,bensanhinta:stations.filter(s=>(s.sources||[s.source]).includes("Bensanhinta.fi")).length};
 cache={at:Date.now(),data:{source:"Litrahinta.net, Polttoaine.net, Bensanhinta.fi",sourceUrl:[LITRA,POLTTO,"https://www.bensanhinta.fi/"],fetchedAt:new Date().toISOString(),sourceCounts:counts,sourceErrors:errors,stations}};
 return cache.data;
}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,"http://"+req.headers.host);
 if(url.pathname==="/api/prices"){
  try{const data=await getPrices();res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"public, max-age=60"});res.end(JSON.stringify(data));}
  catch(error){res.writeHead(502,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify({error:"Hintatietojen haku epäonnistui.",detail:error.message}));}
  return;
 }
 if(url.pathname==="/api/health"){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:true,app:"TankkiVahti"}));return;}
 const requested=url.pathname==="/" ? "/index.html" : url.pathname;
 const file=path.join(__dirname,"public",path.normalize(requested).replace(/^(?:\.\.\/)+/,""));
 try{const body=await readFile(file);res.writeHead(200,{"Content-Type":MIME[path.extname(file)]||"application/octet-stream"});res.end(body);}
 catch{res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"});res.end("Not found");}
});
server.listen(PORT,()=>console.log("TankkiVahti käynnissä portissa "+PORT));