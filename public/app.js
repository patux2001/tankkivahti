const state={fuel:"e10",stations:[],position:null};
const labels={e10:"95 E10",e98:"98 E5",diesel:"Diesel"};
const timeKeys={e10:"t95",e98:"t98",diesel:"tdiesel"};
const $=id=>document.getElementById(id);
const fmt=n=>Number(n).toFixed(3).replace(".",",");
function reportTime(s){return s[timeKeys[state.fuel]]||null;}
function ageDays(value){
  if(!value)return Infinity;
  const d=new Date(value);
  if(!Number.isNaN(d.getTime()))return Math.max(0,Math.floor((new Date().setHours(0,0,0,0)-new Date(d.getFullYear(),d.getMonth(),d.getDate()))/86400000));
  const m=String(value).match(/^(\d{1,2})\.(\d{1,2})\./);
  if(!m)return Infinity;
  const now=new Date(),year=Number(m[2])>now.getMonth()+1?now.getFullYear()-1:now.getFullYear();
  return Math.max(0,Math.floor((new Date(now.getFullYear(),now.getMonth(),now.getDate())-new Date(year,Number(m[2])-1,Number(m[1])))/86400000));
}
function ageText(value){
  const days=ageDays(value);
  if(!Number.isFinite(days))return "Ilmoitusaika ei saatavilla";
  if(days===0)return "Ilmoitettu tänään";
  if(days===1)return "Ilmoitettu eilen";
  return `Ilmoitettu ${days} päivää sitten`;
}
function priceOf(s){return s[state.fuel]??null;}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function distanceKm(s){
  if(!state.position)return null;
  const rad=x=>x*Math.PI/180, a=state.position;
  const dLat=rad(s.lat-a.lat),dLon=rad(s.lon-a.lon);
  const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(s.lat))*Math.sin(dLon/2)**2;
  return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function render(){
  const localStations=state.stations.map(s=>({...s,distance:distanceKm(s)})).filter(s=>!state.position||s.distance<=50).sort((a,b)=>(a.distance??Infinity)-(b.distance??Infinity));
  const withPrice=localStations.filter(s=>Number.isFinite(priceOf(s)));
  const allNearby=withPrice.map(s=>({...s,distance:distanceKm(s)})).sort((a,b)=>{
    if(state.position)return a.distance-b.distance;
    return (a.city||"").localeCompare(b.city||"","fi");
  });
  const nearby=allNearby;
  const eligible=nearby.filter(s=>ageDays(reportTime(s))<=5);
  const fresh=eligible.filter(s=>ageDays(reportTime(s))<=2).sort((a,b)=>priceOf(a)-priceOf(b));
  const aging=eligible.filter(s=>ageDays(reportTime(s))>=3).sort((a,b)=>ageDays(reportTime(a))-ageDays(reportTime(b))||priceOf(a)-priceOf(b));
  const best=fresh[0]||null;
  const localFallback=nearby.length===0?localStations:localStations;
  $("bestPrice").innerHTML=best?`${fmt(priceOf(best))}<small> €/l</small>`:"–<small> €/l</small>";
  $("bestStation").textContent=best?`${best.name} · ${best.city}`:(aging.length?"Ei tuoreita hintoja – tarkista asemalta":(localStations.length?"Lähialueen asemille ei ole ilmoitettu tämän polttoaineen hintaa":"Ei asemia 50 km säteellä"));
  $("bestDate").textContent=best?ageText(reportTime(best)):(aging.length?"Listassa vain vanhempia hintoja":(localStations.length?"Näytetään lähiasemat ilman hintaa":"Ei asemia valitulla säteellä"));
  let sorted=[...fresh,...aging];
  if(!sorted.length)sorted=localStations;
  if($("sortSelect").value==="name")sorted.sort((a,b)=>a.name.localeCompare(b.name,"fi"));
  const shown=sorted.slice(0,40);
  $("stationList").innerHTML=shown.length?shown.map((s,i)=>{
    const days=ageDays(reportTime(s)),old=days>=3,q=encodeURIComponent(s.name+" "+s.city);
    const dist=Number.isFinite(s.distance)?` · noin ${s.distance.toFixed(1).replace(".",",")} km`:"";
    const p=priceOf(s); const shownPrice=Number.isFinite(p)?`${fmt(p)}<small> €/l</small>`:`<small>Ei ${labels[state.fuel]}-hintaa</small>`;
    return `<article class="station-card"><div><div class="station-name">${esc(s.name)}</div><div class="station-meta">${esc(s.city)}${dist}</div></div><div class="station-price">${shownPrice}</div><div class="station-actions"><span class="station-age ${old?"stale":""}">${p?ageText(reportTime(s)):"Hintaa ei ilmoitettu"} · Lähde: ${esc((s.sources||[s.source||"Tuntematon"]).join(", "))}${old?" · Tarkista hinta":""}</span><a class="map-link" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">Avaa kartta ↗</a></div></article>`;
  }).join(""):`<div class="error-card">${state.position?"Yhtään ilmoitettua hintaa ei löytynyt 50 km säteeltä sijainnistasi tälle polttoaineelle. Kokeile toista polttoainetta tai tarkista myöhemmin.":"Ei löytynyt asemia, joilla olisi ilmoitettuja hintoja tälle polttoaineelle."}</div>`;
  const prices=fresh.map(priceOf),diff=prices.length>1?(Math.max(...prices)-Math.min(...prices))*Number($("litres").value):0;
  $("savings").textContent=prices.length>1?diff.toFixed(2).replace(".",",")+" €":"Ei riittävästi tuoreita hintoja";
}
async function loadPrices(){
  $("stationList").innerHTML='<div class="loading-card">Haetaan Suomen asemien hintatietoja…</div>';
  try{
    const r=await fetch("/api/prices",{cache:"no-store"}),data=await r.json();
    if(!r.ok)throw new Error(data.detail||data.error);
    state.stations=data.stations||[];
    $("updatedAt").textContent=`${state.stations.length} asemaa · Litrahinta ${data.sourceCounts?.litrahinta||0}, Polttoaine.net ${data.sourceCounts?.polttoaineNet||0}, Bensanhinta.fi ${data.sourceCounts?.bensanhinta||0} · ${new Date(data.fetchedAt).toLocaleTimeString("fi-FI",{hour:"2-digit",minute:"2-digit"})}`;
    render();
  }catch(e){
    $("stationList").innerHTML=`<div class="error-card">Hintojen haku ei onnistunut: ${esc(e.message)}<br><a href="https://litrahinta.net" target="_blank" rel="noopener">Avaa Litrahinta ↗</a></div>`;
    $("bestPrice").innerHTML="–<small> €/l</small>";$("bestStation").textContent="Yhteys hintalähteeseen epäonnistui";$("bestDate").textContent="Yritä myöhemmin";
  }
}
function locate(){
  if(!navigator.geolocation){$("locationStatus").textContent="Sijainti ei ole tuettu tässä selaimessa.";return;}
  $("locationStatus").textContent="Haetaan sijaintia…";
  navigator.geolocation.getCurrentPosition(pos=>{
    state.position={lat:pos.coords.latitude,lon:pos.coords.longitude};
    $("locationStatus").textContent="Näytetään hinnalliset asemat 50 km säteellä";
    render();
  },()=>{$("locationStatus").textContent="Sijaintilupaa ei saatu. Näytetään asemat kaupungeittain.";},{enableHighAccuracy:true,timeout:12000,maximumAge:300000});
}
document.querySelectorAll(".fuel-tab").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".fuel-tab").forEach(x=>x.classList.remove("active"));
  b.classList.add("active");state.fuel=b.dataset.fuel;render();
}));
$("refreshBtn").addEventListener("click",loadPrices);
$("locationBtn").addEventListener("click",locate);
$("sortSelect").addEventListener("change",render);
$("litres").addEventListener("input",e=>{$("litreValue").textContent=e.target.value;render();});
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
loadPrices();
// Pyydä sijaintilupa heti sovelluksen avautuessa; painike jää varavaihtoehdoksi.
locate();
setInterval(loadPrices,15*60*1000);