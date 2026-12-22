import fs from 'fs'; import '../site/engine.js';
const E=globalThis.Engine, d=JSON.parse(fs.readFileSync('site/data.json')); E.init(d);
const go=(p,name,max)=>{const o=E.routes(p,max).find(x=>x.name===name); if(!o) throw new Error('no route to '+name+' max '+max); p.edges.push(...o.path)};
const show=(start,seq,max)=>{const p={start:d.starts[start][1],edges:[]}; for(const s of seq) go(p,s,max);
 for(const g of E.stages(p)) console.log(E.clock(g.t0),g.lift?.name,'=>',g.items.map(i=>`${i.name||'(connector)'}[${i.d}] ${Math.round(i.len)}m`).join(' > ')); console.log(E.stats(p)); 
 const c=E.encode({...p,title:'Tést ☃'}); const q=E.decode(c); if(JSON.stringify(q.edges)!==JSON.stringify(p.edges)||q.title!=='Tést ☃')throw 1; console.log(c.length,'\n'); return p};
show(0,['Whistler Village Gondola','Emerald 6 Express','Emerald 6 Express','PEAK 2 PEAK to Blackcomb','Jersey Cream Express','7th Heaven Express','7th Heaven Express','Crystal Ridge Express','Blackcomb Gondola'],2);
show(2,['Creekside Gondola','Big Red Express','Harmony 6 Express','Symphony Express','Symphony Express','Emerald 6 Express','PEAK 2 PEAK to Blackcomb'],2);
show(0,['Whistler Village Gondola','Emerald 6 Express','Garbanzo Express','Fitzsimmons Express'],1);
show(1,['Blackcomb Gondola','Glacier Express','Showcase Quad','Showcase Quad','Glacier Express','Jersey Cream Express','7th Heaven Express'],3);
for(const [li,l] of d.lifts.entries()){const p={start:l[4],edges:[]};const e=d.edges.findIndex(e=>e[8]===li&&e[9]===1);p.edges=[e];
 for(const m of [1,2,4]){const o=E.options(p,m); if(m!=2&&o.runs.length+o.lifts.length)continue; console.log(l[0],'max',m,'| lifts:',o.lifts.map(x=>x.name+' '+Math.round(x.dist)).join(', '),'| runs:',o.runs.map(x=>x.name+x.d).join(', '))}}
