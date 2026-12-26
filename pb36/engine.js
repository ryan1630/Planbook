'use strict'
const $=id=>document.getElementById(id), product='大家鸿享一生年金保险（分红型）'
const fail=()=>{throw Error('无法读取完整数据，请确认是已适配的原版 .xlsx，并重算保存。')}
function numberOf(v){
 if(v==null||!String(v).trim())return NaN
 return Number(String(v).trim().replace(/[,，￥¥\s]/g,'').replace(/[%％]$/,''))
}
async function parse(file){
 if(file.size>20000000)fail()
 const bytes=await file.arrayBuffer(),v=new DataView(bytes),u=i=>v.getUint16(i,true),l=i=>v.getUint32(i,true),entries=new Map()
 let end=bytes.byteLength-22
 while(end>0&&l(end)!==0x06054b50)end--
 if(!end||u(end+10)>300)fail()
 for(let n=u(end+10),i=l(end+16);n--;){
  if(l(i)!==0x02014b50)fail()
  entries.set(new TextDecoder().decode(new Uint8Array(bytes,i+46,u(i+28))),i)
  i+=46+u(i+28)+u(i+30)+u(i+32)
 }
 async function read(name,consume,raw=false){
  let i=entries.get('xl/'+name+(raw?'':'.xml'));if(i==null)fail()
  let j=l(i+42),start=j+30+u(j+26)+u(j+28),stream=new Blob([new Uint8Array(bytes,start,l(i+20))]).stream()
  if(u(i+10)===8)stream=require('stream').Readable.toWeb(require('stream').Readable.fromWeb(stream).pipe(require('zlib').createInflateRaw()))
  else if(u(i+10))fail()
  let reader=stream.pipeThrough(new TextDecoderStream()).getReader(),s='',len=0
  for(;;){
   const {value,done}=await reader.read();if(done)break
   len+=value.length;if(len>(consume?90000000:12000000))fail()
   s+=value
   if(consume){let rows=s.split('</row>');s=rows.pop();if(s.length>100000)fail()
    for(const row of rows){
     let c={}
     for(let m of row.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?<!\/)>(?:<f[^>]*\/>|<f[^>]*>[^<]*<\/f>)?<v>([^<]+)<\/v>/g))c[m[1]]=m[2]
     consume(c)
    }
   }
  }
  if(len>0)return s;fail()
 }
 const decode=x=>x.replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0]==='x'?parseInt(n.slice(1),16):Number(n))).replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>').trim()
 const content=x=>decode([...x.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map(m=>m[1]).join(''))
 const strings=entries.has('xl/sharedStrings.xml')?[...(await read('sharedStrings')).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>content(m[1])):[]
 async function sheet(i){
  let out={},rawSheet=await read('worksheets/sheet'+i)
  for(let [,attrs,body] of rawSheet.matchAll(/<c\s([^>]*?)(?<!\/)>([\s\S]*?)<\/c>/g)){
   let key=attrs.match(/\br="([A-Z]+\d+)"/)?.[1],v=body.match(/<v>([^<]+)<\/v>/)?.[1]
   if(key)out[key]=attrs.includes('t="s"')?strings[v]:v??(body.includes('<is>')?content(body):undefined)
  }
  for(let [,a,n,b] of rawSheet.matchAll(/<mergeCell\s+ref="([A-Z]+)(\d+):([A-Z]+)\d+"/g)){
   let v=out[a+n]
   if(!v||Number.isFinite(numberOf(v)))continue
   let idx=k=>[...k].reduce((x,y)=>x*26+y.charCodeAt(0)-64,0)
   for(let j=idx(a)+1;j<=Math.min(idx(b),120);j++){
    let c=j<=26?String.fromCharCode(j+64):String.fromCharCode(64+Math.floor((j-1)/26),65+(j-1)%26)
    out[c+n]??=v
   }
  }
  return out
 }
 const wb=await read('workbook')
 try{
 const a=await sheet(1),title=a.B1?.trim()||''
 const check=b=>{if(!b)throw Error('已识别产品，但费率表或演示参数不完整。请用 Excel 全部重算后保存原版 .xlsx 再导入。')}
 if(title==='大家恒兴两全保险'){
  const demo=await sheet(3),out=await sheet(2),data={}
  const init={sex:+demo.N3,term:+demo.N4,span:+demo.N5,age:+demo.N6,prem:+demo.N9}
  check(a.E7===('保险期间'+init.span+'年,交费期间'+init.term+'年')&&+a.I7===init.prem)
  await read('worksheets/sheet5',c=>{
   if(!/^[12]_[35]_(6|8|10)_\d+$/.test(c.A))return
   check(+c.G>0&&+c.H===1000)
   data[c.A]={unit:+c.G,rows:[]}
  })
  await read('worksheets/sheet4',c=>{
   let t=data[[c.C,c.D,c.E,c.F].join('_')]
   if(!t)return
   check(Number.isFinite(+c.K)&&+c.K>=0&&+c.G>0&&+c.I===t.unit)
   t.rows[+c.G-1]=+c.K
  })
  for(let sex of [1,2])for(let age=0;age<=75;age++)for(let [term,span] of [[3,6],[3,8],[3,10],[5,8],[5,10]]){
   let t=data[[sex,term,span,age].join('_')]
   check(t&&t.rows.length===span&&t.rows.filter(Number.isFinite).length===span&&t.rows.at(-1)===0)
  }
  const t={kind:'e',data,init}
  for(let row of heng(t,init)) [0,2,3,4,9,5].forEach((k,i)=>check(Math.abs(+out[String.fromCharCode(66+i)+(5+row[0])]-row[k])<.011))
  return t
 }
 if(title===uni){
  check(wb.includes('name="RP"'))
  let d=await sheet(3),r=await sheet(5),rp=[]
  check(+d.D15===6&&+d.D16===3&&+d.N1===.025&&+d.Z1===0&&+d.T1===1.01&&+d.U1===1.025)
  for(let i=0;i<81;i++){
   let j=i+2
   rp[i]=[+r['B'+j],+r['C'+j]]
   check(+r['A'+j]===i&&rp[i].every(x=>x>=0&&x<1))
  }
  for(let i=0;i<6;i++)check(+d['AC'+(6+i)]===[.95,.96,.97,.98,.99,0][i]&&+d['E'+(6+i)]===0&&(i>=3||+d['AJ'+(17+i)]===[.045,.027,.018][i]))
  return {kind:'u',rp,init:{sex:a.L4==='男'?1:2,age:+a.H4,term:3,prem:+a.I7,actual:+a.G8||3}}
 }
 let key=Object.keys(products).find(k=>products[k][0]===title)
 if(key){
  let j=key==='j',p=key==='p',data={},sm=await sheet(4)
  await read('worksheets/sheet'+(j?6:5),c=>{
   if(!(+c.C>0&&+c.D>0&&+c.F>=0))return
   data[[c.C,c.D,c.F].join('_')]={unit:+(j?c.H:c.G),rows:[]}
  })
  await read('worksheets/sheet'+(j?5:6),c=>{
   let t=data[[c.C,c.D,c.F].join('_')]
   if(!t||!(+c.G>0))return
   check(Number.isFinite(+c.K)&&(!p||Number.isFinite(+c.P)))
   t.rows[+c.G-1]=p?[+c.K,+c.P]:[+c.K]
  })
  for(let sex of [1,2])for(let [term,max] of Object.entries(products[key][1]))for(let age=0;age<=max;age++){
   let t=data[[sex,term,age].join('_')]
   check(t&&t.unit>0&&t.rows.filter(Boolean).length===106-age&&t.rows.length===106-age)
  }
  if(['z','x','v'].includes(key)){
   for(const id of Object.keys(data))if(!/^[12]_/.test(id))delete data[id]
   const z=key==='z',init={sex:+sm[z?'B6':'B5'],age:+sm[z?'B7':'B6'],term:+sm[z?'B9':'B8'],prem:+sm.B4}
   const table={kind:key,data,init},out=z?a:await sheet(2)
   const rows=moreRows(table,init)
   check(rows.length===106-init.age&&init.prem>0)
   for(const r of rows){
    const n=r[0]+(z?11:4),fields=key==='v'?[0,2,3,9,4,5]:z?[0,1,2,3,4,5]:[0,2,3,9,10,11,4,5]
    fields.forEach((k,i)=>check(Math.abs(+out[String.fromCharCode(66+i)+n]-r[k])<0.011))
   }
   return table
  }
  return {kind:key,data,init:{sex:j?+sm.C6:+sm.B5,age:j?+sm.B7:+sm.B6,term:j?+sm.B9:+sm.B8,prem:j?+a.I7:+sm.B4}}
 }
 if(title===hfTitle){
  let data={},sm=await sheet(4)
  check(+sm.B23===.0175&&+sm.B21===.035&&+sm.B22===.7)
  await read('worksheets/sheet5',c=>{
   if(/^[12]_(1|3|5|10)_\d+$/.test(c.A)&&+c.H===1000&&+c.G>0)data[c.A]={sa:+c.G,rows:[]}
  })
  await read('worksheets/sheet6',c=>{
   let m=c.A?.match(/^([12])_(1|3|5|10)_T106_(\d+)_(\d+)$/)
   if(!m)return
   let t=data[m.slice(1,4).join('_')]
   check(t&&+c.I===t.sa&&[+c.K,+c.P].every(x=>Number.isFinite(x)&&x>=0))
   t.rows[+m[4]-1]=[+c.K,+c.P]
  })
  for(let sex of [1,2])for(let [term,max] of Object.entries(hfMax))for(let age=0;age<=max;age++){
   let t=data[[sex,term,age].join('_')]
   check(t&&t.rows.length===106-age&&t.rows.filter(Boolean).length===t.rows.length)
  }
  return {kind:'h',data,init:{age:+a.H4,sex:a.L4==='男'?1:2,term:+sm.B9,prem:+a.I7}}
 }
 if(title===changTitle){
  let data={},summary=await sheet(4)
  check(+summary.B20===.0175&&+summary.B21===.035&&+summary.B22===.7)
  await read('worksheets/sheet5',c=>{
   if(/^[12]_[135]_\d+$/.test(c.A)&&+c.H===1000&&+c.G>0)data[c.A]={sa:+c.G,rows:[]}
  })
  await read('worksheets/sheet6',c=>{
   let m=c.A?.match(/^([12])_([135])_T106_(\d+)_(\d+)$/)
   if(!m)return
   let t=data[m.slice(1,4).join('_')]
   check(t&&+c.I===t.sa&&[+c.K,+c.P].every(x=>Number.isFinite(x)&&x>=0))
   t.rows[+m[4]-1]=[+c.K,+c.P]
  })
  check(Object.keys(data).length===466)
  for(let [key,t] of Object.entries(data))check(t.rows.length===106-key.split('_')[2]&&t.rows.filter(Boolean).length===t.rows.length)
  return {kind:'c',data,init:{age:+a.H8,sex:a.L8==='男'?1:2,term:+summary.B8,prem:+a.I11}}
 }
 if(title===fixed){
  let data={},n=0
  check(wb.includes('name="CV table"'))
  await read('worksheets/sheet5',c=>{
   if(/^[12]_[135]_\d+$/.test(c.A)&&+c.H===1000&&+c.I>0)data[c.A]={sa:+c.I,rows:[]}
  })
  await read('worksheets/sheet6',c=>{
   let m=c.A?.match(/^([12])_([135])_T106_(\d+)_(\d+)$/)
   if(!m)return
   let t=data[m.slice(1,4).join('_')]
   check(t&&+c.I===t.sa&&+c.K>=0&&Number.isFinite(+c.K))
   t.rows[+m[4]-1]=+c.K;n++
  })
  check(Object.keys(data).length===466)
  for(let [k,t] of Object.entries(data))check(t.rows.length===106-k.split('_')[2]&&t.rows.filter(Number.isFinite).length===t.rows.length)
  return {kind:'f',data,init:{sex:a.L8==='男'?1:2,age:+a.H8,term:+a.G11,prem:+a.I11}}
 }
 if(!strings.some(x=>x.includes(product)))fail()

 let summary=await read('worksheets/sheet4')
 for(let [n,x] of [[20,.0175],[21,.035],[22,.7],[23,.0175]])if(+summary.match(new RegExp('<c r="B'+n+'"[^>]*><v>([^<]+)'))?.[1]!==x)fail()
 let table={},total=0
 await read('worksheets/sheet5',c=>{
  if(!/^[12]_\d+_\d+$/.test(c.A))return
  if(+c.G>0&&+c.H===1000)table[c.A]={sa:+c.G,rows:[]}
 })
 await read('worksheets/sheet6',c=>{
  let m=c.A?.match(/^([12])_(\d+)_T106_(\d+)_(\d+)$/);if(!m)return
  let item=table[m.slice(1,4).join('_')];if(!item||+c.I!==item.sa||+c.H!==( +c.G<=+c.D?1000:0)||+c.O!==0||![+c.K,+c.P].every(x=>Number.isFinite(x)&&x>=0))fail()
  item.rows[+m[4]-1]=[+c.K,+c.P];total++
 })
 let valid=0
 for(let [key,item] of Object.entries(table)){
  let n=106-key.split('_')[2]
  if(item.rows.length!==n||item.rows.filter(Boolean).length!==n)fail()
  valid+=n
 }
 if(valid!==40888||total!==valid||Object.keys(table).length!==588)fail()
 return table
 }catch(e){fail()}
}
const money=x=>Math.round(x*100+1e-7)/100
function irr(flow,end){
 let changed=false
 for(let x of flow){if(x>0)changed=true;if(changed&&x<0)return '—'}
 let lo=-1,hi=100
 const balance=r=>flow.reduce((b,x)=>(b+x)*(1+r),0)+end
 if(end<=0||balance(hi)>0)return '—'
 for(let i=0;i<55;i++){let m=(lo+hi)/2;if(balance(m)>0)lo=m;else hi=m}
 return ((lo+hi)*50).toFixed(2)+'%'
}
const changTitle='大家鸿享长盈年金保险（分红型）'
const changNames=['保单年度','年末年龄','当期保费','身故保险金','现金价值','年金+红利累积','当年给付','预期年化单利','预期年化复利（IRR）','累计保费','乐享金','生存年金','满期金','当年演示红利','累积红利','年金累积余额','当年现金领取','预期生存总额','保证现金领取IRR','基本保额','保证年化单利']
function changRows(t,s){
 let {sex,age,term,prem,mode,ratio,ar,dr}=s,src=t.data[[sex,term,age].join('_')],sa=src.sa*prem/1000
 let a=0,d=0,received=0,base=0,last=0,prev=0,flow=[],guaranteed=[],first=term===5?6:5
 return src.rows.map(([k,p],i)=>{
  let y=i+1,pay=y<=term?prem:0,paid=Math.min(y,term)*prem,cv=k*prem/1000,final=y===src.rows.length
  let gift=y===first?sa:0,ann=y>first&&!final?money(paid*.0175):0,mat=final?money(paid*1.0175):0
  let benefit=money(gift+ann+mat),div=money(p*prem/1000*ratio)
  a=mode&2?money(money(a*(1+ar/100))+benefit):0
  d=mode&1?money(money(d*(1+dr/100))+div):0
  let cash=(mode&2?0:benefit)+(mode&1?0:div)
  base+=paid;received+=cash;flow.push(last-pay);guaranteed.push(prev-pay);prev=benefit;last=cash
  let total=money(a+d+cv+received)
  return [y,age+y,pay,Math.max(paid,cv+benefit),cv,money(a+d),benefit,((total-paid)/base*100).toFixed(2)+'%',irr(flow,cv+a+d+cash),paid,gift,ann,mat,div,d,a,cash,total,irr(guaranteed,cv+benefit),sa,simpleRate(cv+sa*(y>=first)+paid*.0175*Math.max(0,y-first)+(final?paid:0),paid,y,term)]
 })
}
function simpleRate(total,paid,y,term){
 const years=y-(Math.min(y,term)-1)/2
 return ((total-paid)*100/(paid*years)).toFixed(2)+'%'
}
const hfTitle='大家鸿福优选终身寿险（分红型）',hfMax={1:70,3:69,5:68,10:65}
const hfNames=['保单年度','年末年龄','当期保费','累计保费','身故/全残给付','现金价值','有效保额','当年演示红利','累计演示红利（不计息）','累积红利余额','当年现金领取','累计现金领取','基本保额','预期生存总额','保证现金领取IRR','预期年化复利（IRR）','保证年化单利','预期年化单利']
function hfRows(t,s){
 const {age,sex,term,prem,ratio,mode,dr}=s,src=t.data[[sex,term,age].join('_')],sa=src.sa*prem/1000,g=[],f=[]
 let last=0,bal=0,received=0,total=0
 return src.rows.map(([k,p],i)=>{
  let y=i+1,a=age+i,pay=i<term?prem:0,paid=prem*Math.min(term,y),cv=k*prem/1000,eff=sa*1.0175**i
  let death=Math.max(cv,paid*(a<18?1:a<=40?1.6:a<=60?1.4:1.2),a>=18&&y>term?eff:0)
  let div=money(money(p*prem/1000)*ratio)
  bal=mode?money(bal*(1+dr/100)+div):0
  g.push(-pay);f.push(last-pay);last=mode?0:div;received+=last;total+=div
  let end=cv+bal+received
  return [y,a+1,pay,paid,death,cv,eff,div,total,bal,last,received,sa,end,irr(g,cv),irr(f,cv+bal+last),simpleRate(cv,paid,y,term),simpleRate(end,paid,y,term)]
 })
}
const products={v:['大家佑享一生养老年金保险',{1:80,3:80,5:75,10:70},1000],
 x:['大家欣享年年养老年金保险',{1:75,3:75,5:70},1000],
 z:['大家久安99终身寿险',{1:70,3:70,5:70,6:70,10:65,20:55},1000],
 p:['大家鸿裕相伴养老年金保险（分红型）',{1:80,3:75,5:75},10000],
 y:['大家悦享年丰年金保险',{1:70,3:80,5:75},10000],
 j:['大家传家金福终身寿险',{1:70,3:65,5:65,10:65,15:60,20:55,30:45},1000000],
 l:['大家佑享长乐养老年金保险',{1:80,3:80,5:75,10:70},1000]
}
const common=['保单年度','年末年龄','当期保费','累计保费','身故给付','现金价值','基本保额','保证年化单利','保证现金领取IRR']
const labels={
 x:common.concat('养老年金','祝寿金','满期给付','累计领取','现价+累计领取'),
 z:['保单年度','年末年龄','当期保费','累计保费','身故/全残保险金','现金价值','基本保额','保证年化单利','保证年化复利（IRR）','有效保额','现价增长金额','当年现价递增率','现价同比增长率'],
 p:common.concat('养老年金','乐养年金','当年演示红利','累积红利余额','年金累积余额','累计现金领取','预期生存总额','预期年化单利','预期年化复利（IRR）'),
 y:common.concat('乐享金','生存年金','满期给付','累计现金领取','现价+累计领取','按2%累积演示','现价+演示余额'),
 j:common,l:common.concat('养老年金','累计现金领取','现价+累计领取')
}
const presets={x:[1,2,3,4,5,9,10,11,12,13,7,8],z:[1,2,3,4,5,9,7,8],p:[1,2,4,5,9,10,11,15,7,8,16,17],y:[1,2,3,4,5,9,10,11,12,13,7,8],j:[1,2,3,6,4,5,7,8],l:[1,2,3,4,5,9,10,11,7,8]}
function moreRows(t,s){
 const k=t.kind,j=k==='j',p=k==='p',y=k==='y', {sex,age,term,mode,ar,dr,ratio}=s,src=t.data[[sex,term,age].join('_')]
 let prem=j?s.prem*src.unit/1000:s.prem,sa=j?s.prem:prem*src.unit/1000
 let paidOut=0,bal=0,divBal=0,cash=0,last=0,prev=0,g=[],f=[]
 return src.rows.map((values,i)=>{
  let n=i+1,a=age+n,pay=n<=term?prem:0,paid=Math.min(n,term)*prem,cv=values[0]*s.prem/1000
  let start=sex===1?60:55,first=term===5?6:5,ann=a>=start?sa*(k==='v'?Math.min(n,term):1):0,extra=p&&a<Math.max(age+11,start+10)?2*ann:0
  let gift=n===first?sa:0,regular=n>first&&a<106?money(paid*.02):0,mat=a===106?money(paid*1.02):0
  if(k==='x'||k==='z'){
   const z=k==='z',pension=!z&&a>=start&&a<106?paid*.02:0,birthday=!z&&a===90?sa:0,end=!z&&a===106?paid*.02:0
   const income=pension+birthday+end,effective=sa*1.02**i
   const payout=z?Math.max(cv,paid*(a<=18?1:a<=41?1.6:a<=61?1.4:1.2),a>18&&n>term?effective:0):Math.max(paid-(a>90?paidOut:0),cv+income)
   g.push(prev-pay);prev=income;paidOut+=income
   const row=[n,a,pay,paid,payout,cv,sa,simpleRate(cv+paidOut,paid,n,term),irr(g,cv+income)]
   const prior=i?src.rows[i-1][0]*prem/1000:0
   return z?row.concat(effective,n>=6?cv-prior:'',n>=6?((cv-prior)/paid*100).toFixed(2)+'%':'',n>=6&&prior?((cv/prior-1)*100).toFixed(2)+'%':''):row.concat(pension,birthday,end,paidOut,cv+paidOut)
  }
  let ben=j?0:y?gift+regular+mat:ann+extra
  let death=j?(a<=18?paid:sa*(a<=60?1.1:1)):Math.max(paid,cv+ben)
  g.push(prev-pay);prev=ben;paidOut+=ben
  let r=[n,a,pay,paid,death,cv,sa,simpleRate(cv+paidOut,paid,n,term),irr(g,cv+ben)]
  if(j)return r
  if(y){bal=bal*1.02+ben;return r.concat(gift,regular,mat,paidOut,cv+paidOut,bal,cv+bal)}
  if(!p)return r.concat(ann,paidOut,cv+paidOut)
  let div=money(values[1]*prem/1000*ratio)
  bal=mode&2?money(money(bal*(1+ar/100))+ben):0
  divBal=mode&1?money(money(divBal*(1+dr/100))+div):0
  f.push(last-pay);last=(mode&2?0:ben)+(mode&1?0:div);cash+=last
  let total=cv+bal+divBal+cash
  return r.concat(ann,extra,div,divBal,bal,cash,total,simpleRate(total,paid,n,term),irr(f,cv+bal+divBal+last))
 })
}
function heng(t,s){
 const {sex,term,span,age,prem}=s
 if(!Number.isInteger(span)||!Number.isInteger(term)||![3,5].includes(term)||![6,8,10].includes(span)||term===5&&span===6)throw Error('期限组合不支持')
 const src=t.data[[sex,term,span,age].join('_')],sa=src.unit*prem/1000,g=[]
 return src.rows.map((v,i)=>{
  const y=i+1,a=age+y,pay=y<=term?prem:0,paid=Math.min(y,term)*prem,cv=v*prem/1000,mat=y===span?sa:0
  const death=Math.max(cv+mat,paid*(a<=18?1:a<=41?1.6:a<=61?1.4:1.2))
  g.push(-pay)
  return [y,a,pay,paid,death,cv,sa,simpleRate(cv+mat,paid,y,term),irr(g,cv+mat),mat]
 })
}
function calc(table,s){
 if(table.kind==='e')return heng(table,s)
 if(table.kind==='v'&&(!Number.isInteger(s.term)||!(s.term in products.v[1])||s.age>products.v[1][s.term]||s.prem%1000))fail()
 if(products[table.kind])return moreRows(table,s)
 if(table.kind==='h')return hfRows(table,s)
 if(table.kind==='c')return changRows(table,s)
 if(table.kind==='g')fail()
 if(table.kind==='u')return universal(table,s)
 if(table.kind==='f')return fixedRows(table,s)
 const {age,sex,term,prem,mode,ratio,dr,ar}=s,src=table[[sex,term,age].join('_')],sa=src.sa*prem/1000
 let a=0,d=0,sum=0,cash=0,g=[],f=[],last=0
 return src.rows.map(([k,p],i)=>{
  let y=i+1,paid=Math.min(y,term)*prem,pay=i<term?prem:0,cv=k*prem/1000,ann=y>=6?sa:0,div=money(money(p*prem/1000)*ratio)
  sum+=ann
  a=mode&2?money(a*(1+ar/100)+ann):0
  d=mode&1?money(d*(1+dr/100)+div):0
  let now=(mode&2?0:ann)+(mode&1?0:div)
  g.push((i?sa*(i>=6):0)-pay);f.push(last-pay);last=now;cash+=now
  return [y,age+y, pay,paid,Math.max(paid,cv+ann),cv,ann,div,a,d,money(a+d),sum,cv+sum,cv+a+d+cash,irr(g,cv+ann),irr(f,cv+a+d+now),age+i,sa,now,simpleRate(cv+sum,paid,y,term),simpleRate(cv+a+d+cash,paid,y,term)]
 })
}
const uni='大家悠享泰两全保险（万能型）',fixed='大家悦享年年年金保险'
const unames=['保单年度','年末年龄','当期保费','累计保费','初始费用','入账金额','保证风险费','保证持续奖金','保证身故/全残','保证账户价值','保证现金价值','保证满期金','演示风险费','演示持续奖金','演示身故/全残','演示账户价值','演示现金价值','演示满期金','保证现金领取IRR','预期年化复利（IRR）','保证年化单利','预期年化单利']
const fnames=['保单年度','年末年龄','当期保费','累计保费','生存年金','祝寿金','身故给付','现金价值','累计领取','现价+累计领取','保证现金领取IRR','基本保额','第6年起领取IRR','单年持有收益率','保证年化单利']
let kind='d',names
function universal(t,s){
 const settlement=Number(s.settle36??2.5)
 if(!(settlement>=1&&settlement<=2.5))throw Error('结算演示范围 1% 至 2.5%')
 let bal=[0,0],paid=0,base=0,flow=[]
 return Array.from({length:6},(_,i)=>{
  let y=i+1,a=s.age+y,p=y<=s.actual?s.prem:0,fee=p*([.045,.027,.018][i]||0),mult=a<=18?1:a<=41?1.6:a<=61?1.4:1.2
  paid+=p;base+=paid;flow.push(-p)
  let row=[y,a,p,paid,fee,p-fee],ends=[]
  for(let j of [0,1]){
   let bonus=y===6?bal[j]*.025:0,b=bal[j]+p-fee+bonus,risk=t.rp[a-1][s.sex-1]*b*(mult-1)
   b=bal[j]=Math.max(0,(b-risk)*(j?1+settlement/100:1.01))
   let cv=b*[.95,.96,.97,.98,.99,0][i],mat=y===6?b:0
   row.push(risk,bonus,b*mult,b,cv,mat);ends.push(cv+mat)
  }
  return row.concat(ends.map(x=>irr(flow,x)),ends.map(x=>((x-paid)*100/base).toFixed(2)+'%'))
 })
}
function fixedRows(t,s){
 let src=t.data[[s.sex,s.term,s.age].join('_')],sum=0,last=0,flow=[],sa=src.sa*s.prem/1000
 return src.rows.map((k,i)=>{
  let y=i+1,a=s.age+y,p=i<s.term?s.prem:0,paid=Math.min(y,s.term)*s.prem,ann=y>=6?paid*.02:0,gift=a===90?sa:0,cv=k*s.prem/1000
  flow.push(last-p);last=ann+gift;sum+=last
  return [y,a,p,paid,ann,gift,paid,cv,sum,cv+sum,irr(flow,cv+last),sa,y<=5?'':irr([-paid,...flow.slice(6)],cv+last),y<=5?'':irr([-src.rows[i-1]*s.prem/1000],cv+last),simpleRate(cv+sum,paid,y,s.term)]
 })
}

async function main(){
 const input=require('fs').readFileSync(0)
 if(process.argv[2]==='parse')return parse(new Blob([input]))
 const [raw,state]=input.toString().split('\n'),t=JSON.parse(raw),s=JSON.parse(state)
 if(t.kind==='g')return t.data
 if(![1,2].includes(s.sex)||!Number.isInteger(s.age)||s.age<0||s.age>80||!Number.isInteger(s.prem)||s.prem<=0||s.prem>1e9||![1,2,3].includes(s.actual)||![0,.5,.8,1].includes(s.ratio)||![0,1,2,3].includes(s.mode)||![s.ar,s.dr].every(x=>x>=0&&x<=10))throw Error('invalid')
 return calc(t,s)
}
main().then(v=>process.stdout.write(JSON.stringify(v))).catch(e=>{console.error(e.message);process.exitCode=1})
