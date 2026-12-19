const fs=require('fs');
const src=fs.readFileSync('js/01_estado_e_dados.js','utf8');
const m=src.match(/function derivePassiveOnHit[\s\S]*?\n    }\n/);
const derive=new Function(m[0]+'; return derivePassiveOnHit;')();
const L=fs.readFileSync('/mnt/user-data/uploads/passivas_nao_mapeadas.txt','utf8').split(/\r?\n/);
const res=[];let n=0;
for(let i=1;i<L.length;i++){
  const mm=L[i].match(/^(\w+)(  \[passiva causa dano\])? :: (.*)$/); if(!mm) continue; n++;
  const names=mm[3].split(' | ').map(c=>c.replace(/\(.*$/,''));
  const d=derive(L[i+1],names);
  if(d) res.push(mm[1].padEnd(12)+d.mode.padEnd(9)+(d.cap||'')+' '+d.calcKey);
}
console.log(n+' campeoes testados; '+res.length+' mapeados\n'+res.join('\n'));
