const H=require('../src/engine.js');
const fs=require('fs');
// random LPs, export to json for scipy check
let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
const out=[];
for(let k=0;k<80;k++){const n=5+Math.floor(rnd()*30),m=3+Math.floor(rnd()*25);
 const c=Array.from({length:n},()=>Math.round((rnd()*20-5)*10)/10);
 const rows=[];for(let i=0;i<m;i++){const a={};for(let j=0;j<n;j++)if(rnd()<.5)a[j]=Math.round(rnd()*10*10)/10;const op=rnd()<.7?'<=':(rnd()<.7?'>=':'=');rows.push({a,op,b:op=='<='?Math.round(rnd()*300)/1:Math.round(rnd()*30)});}
 const ub=Array.from({length:n},()=>20);
 const ints=k%3==0?Array.from({length:Math.min(n,8)},(_,j)=>j):[];
 const r=H.solve({n,c,rows,ub,int:ints});
 out.push({n,c,rows,ub,ints,status:r.status,z:r.z});}
fs.writeFileSync('t.json',JSON.stringify(out));
