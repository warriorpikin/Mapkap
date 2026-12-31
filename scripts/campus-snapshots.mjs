// Generate individual campus requests at build time from the APK's attribution-preserving atlas.
// The public page only downloads the school that the visitor selects.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function points(data, branch, line) {
  let x=Math.round(branch.x*1e6), y=Math.round(branch.y*1e6), offset=0;
  const next=()=>{
    let bits=0,value=0,n=0;
    do {
      n=alphabet.indexOf(data[offset++]??'?');
      if(n<0||bits>30)throw Error('Bad geometry for '+branch.id);
      value|=(n&31)<<bits;bits+=5;
    } while(n>=32);
    return (value>>>1)^-(value&1);
  };
  const coordinates=[];
  while(offset<data.length){
    x+=next();y+=next();coordinates.push([x/1e6,y/1e6]);
    if(line)next(); // Native routing also preserves the OSM vertex identities.
  }
  return coordinates;
}
function bounds(coordinates) {
  const box=[Infinity,Infinity,-Infinity,-Infinity];
  const add=p=>{
    if(Array.isArray(p[0])) return p.forEach(add);
    box[0]=Math.min(box[0],p[0]);box[1]=Math.min(box[1],p[1]);
    box[2]=Math.max(box[2],p[0]);box[3]=Math.max(box[3],p[1]);
  };
  add(coordinates);return box;
}
export function buildSnapshots(dir,source=dir) {
  const atlas=JSON.parse(readFileSync(join(source,'campus-atlas.json'),'utf8'));
  const out=join(dir,'atlas');
  mkdirSync(out,{recursive:true});
  let files=0;
  for(const branch of atlas.branches){
    if(!/^[0-9a-f-]{36}$/.test(branch.id))throw Error('Invalid atlas ID');
    // Town centres have no campus pin, directions or claimed boundary.
    if(branch.precision==='area')continue;
    const data={fetchedAt:atlas.version+'T00:00:00Z',highways:[],buildings:[],areas:[],pois:[]};
    const geometry=branch.boundary;
    const boundary=geometry?{geometry,refs:[branch.source.split('.org/')[1]],names:[branch.name],bbox:bounds(geometry.coordinates)}:null;
    const extent=[[branch.x,branch.y]];
    const seen=new Map();
    for(const [key,kind,properties,encoded,position] of JSON.parse(branch.detail)){
      if(!/^[nw]\d+$/.test(key))continue; // Never label a third-party POI as OpenStreetMap.
      const tags=properties||{building:'yes'};
      const ref=(key[0]==='n'?'node/':'way/')+key.slice(1);
      const count=seen.get(ref)||0;
      seen.set(ref,count+1);
      const id=count?ref+'#'+count:ref;
      const shape=(type,coordinates)=>({type:'Feature',id,properties:{osmRef:ref,tags},geometry:{type,coordinates}});
      if(kind==='n'){
        data.pois.push(shape('Point',position));extent.push(position);
      }else{
        const coords=points(encoded,branch,kind==='l');
        extent.push(coords);
        if(kind==='l')data.highways.push(shape('LineString',coords));
        else data[kind==='b'?'buildings':'areas'].push(shape('Polygon',[coords]));
      }
    }
    if(!boundary&&extent.length===1)continue;
    if(boundary)extent.push(geometry.coordinates);
    data.bbox=bounds(extent);
    writeFileSync(join(out,branch.id+'.json'),JSON.stringify({version:1,attribution:'© OpenStreetMap contributors (ODbL)',boundary,data}));
    files++;
  }
  return files;
}
