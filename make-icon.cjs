const fs=require('node:fs'),z=require('node:zlib');
const size=256,raw=Buffer.alloc((size*4+1)*size);
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
 const X=Math.floor(x/16),Y=Math.floor(y/16);
 let c=[22,19,33];
 if(X>=1&&X<=14&&Y>=1&&Y<=14)c=[65,45,91];
 if(X>=2&&X<=13&&Y>=2&&Y<=13)c=[36,28,55];
 const heights=[3,6,9,5,8,4];
 if(X>=3&&X<=13&&(X-3)%2===0&&Y>=12-heights[(X-3)/2]&&Y<=12)c=[187,156,255];
 const i=y*(size*4+1)+1+x*4;raw[i]=c[0];raw[i+1]=c[1];raw[i+2]=c[2];raw[i+3]=255;
}
function crc(b){let c=0xffffffff;for(let v of b){c^=v;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
function chunk(t,d){let type=Buffer.from(t),b=Buffer.alloc(d.length+12);b.writeUInt32BE(d.length);type.copy(b,4);d.copy(b,8);b.writeUInt32BE(crc(Buffer.concat([type,d])),8+d.length);return b}
let hdr=Buffer.alloc(13);hdr.writeUInt32BE(size,0);hdr.writeUInt32BE(size,4);hdr[8]=8;hdr[9]=6;
let png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',z.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
fs.writeFileSync('icon.png',png);
let ico=Buffer.alloc(22);ico.writeUInt16LE(1,2);ico.writeUInt16LE(1,4);ico.writeUInt16LE(1,10);ico.writeUInt16LE(32,12);ico.writeUInt32LE(png.length,14);ico.writeUInt32LE(22,18);
fs.writeFileSync('icon.ico',Buffer.concat([ico,png]));
