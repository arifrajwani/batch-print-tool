'use strict';
/* Original reader/renderer for the small monochrome compatibility profile. */
const Layout = (()=>{
 const W=472,H=236,DPI=300,BLACK='#151515';
 const own=(o,k)=>Object.hasOwn(o,k);
 const require=(x,error)=>{if(!x)throw new Error(error);};
 const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
 const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
 const common=['id','type','name','visible','ribbon','x','y','w','h','rotate'];
 const keys={line:['color','fill','strokeWidthMm','strokeStyle'],text:['color','fill','size','font','bold','align','wrap','text','centerTextVertically','initialBounds'],image:['src','aspect','lightInk']};
 const manifestKeys=['version','orientation','labelPreset','width','height','rotation','fit','customPrintMode','importPrintMode','labelStockColor','labelStockEnabled','labelStockPreset','stockGradientStart','stockGradientEnd','stockGradientDirection','backgroundBounds','studioCopies','customFonts','customFontLicenses','items','practice'];
 function csv(source){
  require(typeof source==='string'&&source.length<32000,'CSV file is too large.');
  const text=source.replace(/^\uFEFF/,'');let value='', row=[], table=[], state=0;
  function field(){row.push(value);value='';state=0;}
  function line(){field();table.push(row);row=[];}
  for(let i=0;i<text.length;i++){
   const c=text[i];
   if(state===2){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else state=3;}else value+=c;continue;}
   if(c===','){field();continue;}
   if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}
   if(state===3)throw new Error(`CSV line ${table.length+1}: unexpected characters after a quoted field.`);
   if(c==='"'){require(state===0,`CSV line ${table.length+1}: misplaced quote.`);state=2;continue;}
   state=1;value+=c;
  }
  require(state!==2,'CSV has an unclosed quote.');if(state!==0||value||row.length)line();
  while(table.length&&table.at(-1).length===1&&table.at(-1)[0]==='')table.pop();
  require(table.length>=2&&table.length<=101,'CSV must contain 1 to 100 labels.');
  require(table[0].length===2&&table[0][0]==='Serial'&&table[0][1]==='Copies','CSV headers must be exactly Serial,Copies.');
  const seen=new Set();return table.slice(1).map((r,i)=>{
   require(r.length===2&&(/^(?:\d{4}|DEMO-0[1-5])$/).test(r[0])&&r[1]==='1',`CSV line ${i+2}: expected an exact 4-digit serial (or the bundled demo ID) and Copies=1.`);
   require(!seen.has(r[0]),`Duplicate serial ${r[0]} in CSV.`);seen.add(r[0]);return r[0];
  });
 }
 function validate(source){
  require(typeof source==='string'&&source.length<3000000,'Master exceeds the size limit.');
  const m=JSON.parse(source);require(record(m)&&Object.keys(m).every(k=>manifestKeys.includes(k)),'Unsupported master fields. Use the approved 40 × 20 batch master.');
  require(m.version===1&&m.orientation==='landscape'&&m.labelPreset==='40,20'&&String(m.width)==='40'&&String(m.height)==='20','Expected Version 1, 40 × 20 mm, Landscape.');
  require(String(m.rotation)==='0'&&m.fit==='contain'&&m.customPrintMode==='mono'&&m.importPrintMode==='mono'&&m.labelStockEnabled===false&&m.labelStockPreset==='auto'&&m.backgroundBounds===null&&String(m.studioCopies)==='1','Only white preview, one black ribbon, no background or page rotation, one copy.');
  require(m.practice===undefined||m.practice==='M2-DUMMY-FIVE-v1','Unknown practice marker.');
  require(record(m.customFonts)&&Object.keys(m.customFonts).length<=12&&record(m.customFontLicenses),'Invalid embedded font list.');
  for(const [name,data] of Object.entries(m.customFonts)){
   require(/^[A-Za-z0-9 _-]{1,48}$/.test(name)&&typeof data==='string'&&data.length<900000&&/^data:font\/(?:ttf|otf|woff2?);base64,[A-Za-z0-9+/]+=*$/.test(data),'Unsupported embedded font.');
  }
  require(Array.isArray(m.items)&&m.items.length>1&&m.items.length<=64,'Master must contain 2 to 64 layers.');
  const ids=new Set();let serials=0;
  for(const l of m.items){
   require(record(l)&&['text','line','image'].includes(l.type)&&Object.keys(l).every(k=>common.includes(k)||keys[l.type].includes(k)),'Unsupported layer type or options.');
   require(typeof l.name==='string'&&l.name.length<=100&&finite(l.id,0,Number.MAX_SAFE_INTEGER)&&!ids.has(l.id),'Invalid or duplicate layer ID.');ids.add(l.id);
   require(l.visible===true&&l.ribbon==='black'&&finite(l.x,0,100)&&finite(l.y,0,100)&&finite(l.w,0.001,100)&&finite(l.h,0,100)&&(l.rotate===90 ? l.type==='line'&&l.x+l.w/2<=100&&l.y-l.w*W/H/2>=0&&l.y+l.w*W/H/2<=100 : l.rotate===0&&l.x+l.w<=100.01&&l.y+l.h<=100.01),`Unsupported layer geometry: ${l.name}.`);
   if(l.type==='line'){
    require(l.h===0&&l.color==='black'&&l.fill==='none'&&l.strokeStyle==='solid'&&finite(l.strokeWidthMm,.1,10),`Unsupported rule: ${l.name}.`);
   }else require(l.rotate===0&&l.h>0,`Only unrotated artwork and text are supported: ${l.name}.`);
   if(l.type==='text'){
    require(l.color==='black'&&l.fill==='none'&&finite(l.size,.5,64)&&typeof l.bold==='boolean'&&['left','center','right'].includes(l.align)&&l.wrap===false&&l.centerTextVertically===true&&(l.font==='Arial'||own(m.customFonts,l.font)),`Unsupported typography: ${l.name}.`);
    require(typeof l.text==='string'&&l.text.length<=250&&/^[^\r\n\u0000-\u001f]*$/.test(l.text),`Unsupported text in ${l.name}.`);
    if(/[{}]/.test(l.text)){require(l.text==='{{Serial}}'&&l.name==='Global serial','Only the Global serial layer may have a {{Serial}} placeholder.');serials++;}
   }
   if(l.type==='image'){
    require(l.lightInk===false&&finite(l.aspect,.01,100)&&typeof l.src==='string'&&l.src.length<450000&&/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(l.src),`Unsupported artwork: ${l.name}. Use embedded black PNGs.`);
   }
  }
  require(serials===1,'Expected exactly one Global serial layer with {{Serial}}.');
  return m;
 }
 async function load(m){
  const f=new Map();const pics=new Map();
  for(const family of new Set(m.items.filter(l=>l.type==='text').map(l=>l.font))){
   if(family==='Arial')continue;
   // Keep native family names for equivalent shaping, but replace any prior load of that family.
   for(const installed of document.fonts)if(installed.family===family)document.fonts.delete(installed);
   const face=await new FontFace(family,`url("${m.customFonts[family]}")`).load();document.fonts.add(face);f.set(family,face);
  }
  for(const l of m.items.filter(x=>x.type==='image')){
   const image=new Image();image.src=l.src;await image.decode();
   require(image.naturalWidth>0&&image.naturalHeight>0&&image.naturalWidth*image.naturalHeight<=1000000,'Embedded artwork is too large.');
   const scale=document.createElement('canvas');scale.width=Math.max(1,Math.round(l.w*W/100));scale.height=Math.max(1,Math.round(l.h*H/100));
   const brush=scale.getContext('2d');brush.drawImage(image,0,0,scale.width,scale.height);
   const mask=brush.getImageData(0,0,scale.width,scale.height);
   for(let i=0;i<mask.data.length;i+=4){
    require(mask.data[i]===0&&mask.data[i+1]===0&&mask.data[i+2]===0,'Embedded PNG must use black ink and transparency only.');
    mask.data[i]=mask.data[i+1]=mask.data[i+2]=21;
   }
   brush.putImageData(mask,0,0);pics.set(l.id,scale);
  }
  return {m,pics};
 }
 function text(c,l,value,w,h){
  if(!value.trim())return;
  const target=l.size*(DPI/72);
  const useFont=p=>{c.font=`${l.bold?'bold ':''}${p}px "${l.font}",Arial,sans-serif`;};
  useFont(target);
  let chosen=target*Math.min(1,w/Math.max(1,c.measureText(value).width),h/(target*1.15));
  useFont(chosen);
  for(let correction=0;correction<3;correction++){
   const current=c.measureText(value).width;
   if(current<=w+0.000001)break;
   chosen=chosen*w/current*0.999;useFont(chosen);
  }
  c.textAlign=l.align;c.textBaseline='top';
  const ink=c.measureText(value),mid=h/2+(ink.actualBoundingBoxAscent-ink.actualBoundingBoxDescent)/2;
  const x=l.align==='right'?w:l.align==='left'?0:(w+ink.actualBoundingBoxLeft-ink.actualBoundingBoxRight)/2;
  c.fillText(value,x,mid);
 }
 function render(doc,serial){
  const page=document.createElement('canvas');page.width=W;page.height=H;
  const c=page.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,W,H);
  for(const l of doc.m.items){
   const x=l.x*W/100,y=l.y*H/100,w=l.w*W/100,h=l.h*H/100;
   c.save();c.fillStyle=c.strokeStyle=BLACK;c.translate(x+w/2,y+h/2);if(l.rotate)c.rotate(l.rotate*Math.PI/180);
   if(l.type==='line'){
    c.lineWidth=l.strokeWidthMm*DPI/25.4;c.beginPath();c.moveTo(-w/2,0);c.lineTo(w/2,0);c.stroke();
   }else if(l.type==='image')c.drawImage(doc.pics.get(l.id),-w/2,-h/2,w,h);
   else{c.translate(-w/2,-h/2);text(c,l,l.text==='{{Serial}}'?serial:l.text,w,h);}
   c.restore();
  }
  return page;
 }
 function align(page,dx,dy){
  if(dx===0&&dy===0)return page;
  const out=document.createElement('canvas');out.width=W;out.height=H;const c=out.getContext('2d');c.fillStyle='white';c.fillRect(0,0,W,H);c.drawImage(page,dx*DPI/25.4,dy*DPI/25.4);return out;
 }
 return {validate,load,render,align,csv,W,H};
})();
