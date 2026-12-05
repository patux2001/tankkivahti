const state={fuel:"e10",stations:[]};
const labels={e10:"95 E10",e98:"98 E5",diesel:"Diesel"};
const $=id=>document.getElementById(id);
const fmt=n=>Number(n).toFixed(3).replace(".",",");
function ageDays(date){
  if(!date)return Infinity;
  const m=String(date).match(/^(\d{1,2})\.(\d{1,2})\./);
  if(!m)return Infinity;
  const day=Number(m[1]),month=Number(m[2]),now=new Date();
  let year=now.getFullYear();
  if(month>now.getMonth()+1)year--;
  const reported=new Date(year,month-1,day);
  if(Number.isNaN(reported.getTime()))return Infinity;
  return Math.max(0,Math.floor((new Date(now.getFullYear(),now.getMonth(),now.getDate())-reported)/86400000));
}
function ageText(date){
  const days=ageDays(date);
  if(!Number.isFinite(days))return "Päiväys ei saatavilla";
  if(days===0)return "Ilmoitettu tänään";
  if(days===1)return "Ilmoitettu eilen";
  return `Ilmoitettu ${days} päivää sitten`;
}
function priceOf(s){return s[state.fuel]??null;}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function render(){
  const eligible=state.stations.filter(s=>Number.isFinite(priceOf(s))&&ageDays(s.date)<=5);
  const fresh=eligible.filter(s=>ageDays(s.date)<=2).sort((a,b)=>priceOf(a)-priceOf(b));
  const aging=eligible.filter(s=>ageDays(s.date)>=3).sort((a,b)=>ageDays(a.date)-ageDays(b.date)||priceOf(a)-priceOf(b));
  const best=fresh[0]||null;
  $("bestPrice").innerHTML=best?`${fmt(priceOf(best))}<small> €/l</small>`:"–<small> €/l</small>";
  $("bestStation").textContent=best?.name||(aging.length?"Ei tuoreita hintoja – tarkista asemalta":"Hintaa ei saatavilla");
  $("bestDate").textContent=best?ageText(best.date):(aging.length?"Listassa vain 3–5 päivää vanhoja hintoja":"Ei tuoreita hintatietoja");
  let sorted=[...fresh,...aging];
  if($("sortSelect").value==="name"){
    const byName=(a,b)=>a.name.localeCompare(b.name,"fi");
    sorted=[...fresh].sort(byName).concat([...aging].sort(byName));
  }
  $("stationList").innerHTML=sorted.length?sorted.map((s,i)=>{
    const days=ageDays(s.date),old=days>=3,q=encodeURIComponent(s.name+" Seinäjoki");
    return `<article class="station-card"><div><div class="station-name">${esc(s.name)}</div><div class="station-meta">${old?"Vanhempi hintatieto":(i===0?"Edullisin tuore hinta":labels[state.fuel])}</div></div><div class="station-price">${fmt(priceOf(s))}<small> €/l</small></div><div class="station-actions"><span class="station-age ${old?"stale":""}">${ageText(s.date)}${old?" · Tarkista hinta":""}</span><a class="map-link" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">Avaa kartta ↗</a></div></article>`;
  }).join(""):'<div class="error-card">Ei enintään 5 päivää vanhoja päivättyjä hintatietoja tälle polttoaineelle. <a href="https://polttoaine.net/index.php?kaupunki=Sein%C3%A4joki" target="_blank" rel="noopener">Avaa hintalähde ↗</a></div>';
  const prices=fresh.map(priceOf),diff=prices.length>1?(Math.max(...prices)-Math.min(...prices))*Number($("litres").value):0;
  $("savings").textContent=prices.length>1?diff.toFixed(2).replace(".",",")+" €":"Ei riittävästi tuoreita hintoja";
}
async function loadPrices(){
  $("stationList").innerHTML='<div class="loading-card">Haetaan hintatietoja…</div>';
  try{
    const r=await fetch("/api/prices",{cache:"no-store"}),data=await r.json();
    if(!r.ok)throw new Error(data.detail||data.error);
    state.stations=data.stations||[];
    $("updatedAt").textContent="Lähteestä haettu "+new Date(data.fetchedAt).toLocaleTimeString("fi-FI",{hour:"2-digit",minute:"2-digit"});
    render();
  }catch(e){
    $("stationList").innerHTML=`<div class="error-card">Hintojen haku ei onnistunut: ${esc(e.message)}<br><a href="https://polttoaine.net/index.php?kaupunki=Sein%C3%A4joki" target="_blank" rel="noopener">Katso hinnat alkuperäisestä lähteestä ↗</a></div>`;
    $("bestPrice").innerHTML="–<small> €/l</small>";
    $("bestStation").textContent="Yhteys hintalähteeseen epäonnistui";
    $("bestDate").textContent="Yritä myöhemmin";
  }
}
document.querySelectorAll(".fuel-tab").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".fuel-tab").forEach(x=>x.classList.remove("active"));
  b.classList.add("active");state.fuel=b.dataset.fuel;render();
}));
$("refreshBtn").addEventListener("click",loadPrices);
$("sortSelect").addEventListener("change",render);
$("litres").addEventListener("input",e=>{$("litreValue").textContent=e.target.value;render();});
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
loadPrices();
setInterval(loadPrices,15*60*1000);
