global.HNTR=require('../src/engine.js');global.performance=performance;
const M=require('../src/models.js');
const p=M.solveProduction(M.DATA0,{});console.log('prod',p.ok,p.ms.toFixed(1),p.vars,p.cons,Math.round(p.cost),'fill',p.fill.toFixed(4),'OT',p.otH.toFixed(1),p.util.map(r=>r.map(u=>Math.round(u.used)).join(',')));
const p2=M.solveProduction(M.DATA0,{avail:{B:[1,1,0,0,1,1]}});console.log('Bdown',p2.ok,Math.round(p2.cost),p2.fill.toFixed(4),p2.otH.toFixed(1));
const p3=M.solveProduction(M.DATA0,{demandMult:[1,1,1,1.3,1.3,1.3]});console.log('ram',p3.ok,Math.round(p3.cost),p3.fill.toFixed(4),p3.ms.toFixed(1));
const d=M.solveDistribution(M.DATA0,{});console.log('dist',d.ok,d.ms&&d.ms.toFixed(0),d.nodes,Math.round(d.cost),d.trucks,d.gap,d.flows.map(f=>f.s+'>'+f.k+':'+Math.round(f.q)+'/'+f.y).join(' '));
const d2=M.solveDistribution(M.DATA0,{srcAvail:{p2:0}});console.log('dist2',d2.ok,d2.ms.toFixed(0),d2.nodes,Math.round(d2.cost),d2.trucks,d2.gap);
const d3=M.solveDistribution(M.DATA0,{fuelMult:1.4});console.log('dist3',d3.ok,d3.ms.toFixed(0),d3.nodes,Math.round(d3.cost),d3.trucks,d3.gap);
console.log(M.solveInventory(M.DATA0,{}).map(s=>s.id+' eoq'+Math.round(s.eoq)+' rop'+Math.round(s.rop)+' '+s.reorder).join('\n'));
