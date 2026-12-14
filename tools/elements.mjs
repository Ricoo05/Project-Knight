// Regenerate the compact data module from NCBI PubChem. Pass a downloaded JSON file to work offline.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const endpoint='https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON';
const table=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):await (await fetch(endpoint)).json();
const source=table.Table.Row,core={},elements=[];
const periods=[1,3,11,19,37,55,87];
// Representative isotope for each drawing, independent of standard atomic weights.
const masses=[
  1,4,7,9,11,12,14,16,19,20,23,24,27,28,31,32,35,40,
  39,40,45,48,51,52,55,56,59,58,63,64,69,74,75,80,79,84,
  85,88,89,90,93,98,98,102,103,106,107,114,115,120,121,130,127,132,
  133,138,139,140,141,142,145,152,153,158,159,164,165,166,169,174,175,
  180,181,184,187,192,193,195,197,202,205,208,209,209,210,222,
  223,226,227,232,231,238,237,244,243,247,247,251,252,257,258,259,266,
  267,268,269,270,269,278,281,282,285,286,289,290,293,294,294
];
assert.equal(masses.length,118);
for(const {Cell:row} of source){
  const [n,symbol,name,,,config]=row,z=+n;
  const shells=Array.from(core[config.match(/^\[(\w+)\]/)?.[1]]||[]);
  for(const [,shell,count] of config.matchAll(/(\d)[spdf](\d+)/g))shells[shell-1]=(shells[shell-1]||0)+Number(count);
  assert.equal(shells.reduce((sum,v)=>sum+v,0),z);
  core[symbol]=shells;
  const period=periods.filter(s=>s<=z).length;
  let y=period,x=z-periods[period-1]+1;
  if(period===1&&x===2)x=18;
  if((period===2||period===3)&&x>=3)x+=10;
  if(period>=6&&x>=3){
    if(x<=17)y=period+2;
    else x-=14;
  }
  const [weight,negative,radius,ionization,affinity,oxidation,state,melt,boil,discovered]=[3,6,7,8,9,10,11,12,13,16].map(i=>row[i]);
  elements.push({z,symbol,name,family:row[15],config,shells,mass:masses[z-1],x,y,period,
    weight,negative,radius,ionization,affinity,oxidation,state,melt,boil,discovered});
}
assert.equal(new Set(elements.map(e=>e.x+','+e.y)).size,118);
fs.writeFileSync(new URL('../site/elements.js',import.meta.url),'// Derived from PubChem. See tools/elements.mjs.\nexport const elements=[\n'+elements.map(e=>'  '+JSON.stringify(e)).join(',\n')+'\n];\n');
