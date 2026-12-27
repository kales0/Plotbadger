// The busy badger: a small animation of the mascot writing in its journal, drawn pixel by pixel. No image files.
// `frame` gives one picture as palette indices, `paint` puts it on a canvas. The badger can also lie down on its
// journal and sleep: `depth` runs from 0 (awake, writing) to ART_ASLEEP (asleep), and `clock` keeps the sleeper
// breathing and snoring.
/* eslint-disable */

/** The picture is this many pixels wide and high. */
export const ART_W = 96;
export const ART_H = 80;
/** Pictures in one loop of writing, and how long each stays up, in milliseconds. */
export const ART_FRAMES = 240;
export const ART_FRAME_MS = 80;
/** The depth at which the badger is fully asleep, and the pictures in one loop of its breathing. */
export const ART_ASLEEP = 24;
export const ART_SLEEP_FRAMES = 48;

const W = ART_W, H = ART_H;
const colors = ('000000 101326 252138 393447 60556a 918097 b58a7a e1b591 ffdda9 fff0cd fff9e9 ffffff 073043 074959 066474 09848b 17a6a1 54d7bc b0f4dc 8e4424 d47b22 ffb829 ffdb51 fff495 ee9375 744171 a45b98 df82ae ffb1bc ffdadb 452745 847198 80bfb9 ffe8b5').split(' ').map((h) => parseInt(h, 16));

/**
 * Picture `t` of the writing loop, `depth` steps of the way down to sleep, with the sleeper's breathing at
 * `clock`. On a dark background it gets a light outline.
 */
export function frame(t: number, dark = false, depth = 0, clock = 0): Uint8Array {
const ease=(a: number, b: number)=>{const v=Math.min(1,Math.max(0,(depth-a)/(b-a)));return v*v*(3-2*v)}
const mix=(x: number, y: number, p: number)=>Math.round(x+(y-x)*p)
const sink=ease(10,22),settle=ease(0,16),lay=ease(1,13)
const breath=Math.sin(clock*Math.PI/24)
let leaning=false
const buf=new Uint8Array(W*H), R=Math.round, sin=Math.sin
let X=0,Y=0
function dot(c: number, x: number, y: number) {if(leaning)y-=R(x*.11*sink);x+=X;y+=Y+2;if(x>=0&&x<W&&y>=0&&y<H)buf[y*W+x]=c}
function line(c: number, x: number, y: number, u: number, v: number) {let n=Math.max(Math.abs(u-x),Math.abs(v-y),1)
 for(let i=0;i<=n;i++)dot(c,R(x+(u-x)*i/n),R(y+(v-y)*i/n))}
function path(c: number, ...a: number[]) {for(let i=0;i<a.length-2;i+=2)line(c,a[i],a[i+1],a[i+2],a[i+3])}
function poly(c: number, ...a: number[]) {
 const ys=a.filter((_,i)=>i%2),ends: number[]=[]
 for(let y=Math.min(...ys);y<=Math.max(...ys);y++){
 ends.length=0
 for(let j=a.length-2,i=0;i<a.length;j=i,i+=2){
 let x=a[i],v=a[i+1],u=a[j],w=a[j+1]
 if((v>y)!=(w>y))ends.push(x+(u-x)*(y-v)/(w-v))}
 ends.sort((a,b)=>a-b)
 for(let k=0;k<ends.length;k+=2)line(c,R(ends[k]),y,R(ends[k+1]),y)}
 path(c,...a,a[0],a[1])}
function oval(c: number, x: number, y: number, w: number, h: number) {for(let i=-h;i<=h;i++){let d=R(w*Math.sqrt(1-(i/(h+.25))**2));line(c,x-d,y+i,x+d,y+i)}}
function star(x: number, y: number, r: number, c = 22) {if(r<1)return
 line(c,x-r,y,x+r,y);line(c,x,y-r,x,y+r)
 if(r>=3)oval(c,x,y,1,1);dot(11,x,y)}
function tween(...a: number[]) {for(let i=2;i<a.length;i+=2)if(t<=a[i])return R(a[i-1]+(a[i+1]-a[i-1])*(t-a[i-2])/(a[i]-a[i-2]))
 return a[a.length-1]}
const shift=tween(0,-3,24,-1,29,2,32,2,36,5,61,6,70,4,83,4,89,0,102,0,112,-5,132,-3,136,0,139,0,143,5,159,6,166,2,173,-3,184,-4,203,-4,210,0,222,0,232,-3,240,-3)
const rest=tween(0,0,61,0,67,3,87,3,92,1,98,4,102,4,107,0,176,0,182,-1,188,1,192,3,207,3,215,0,240,0)
const writing=t<61||(t>=107&&t<164)||t>=215
const fast=t>=107&&t<164
const phase=fast?(t-107)%8:(t+1)%12
const stroke=writing?(fast?[0,2,1,4,3,6,5,3][phase]:[0,1,0,2,3,2,4,5,4,6,5,2][phase]):2
const hop=[28,35,111,136,142,166,172,210].some(n=>t===n||t===n+1)
const bob=R(.68*sin(t*Math.PI/15))-(hop?1:0)+(writing&&phase>=4&&phase<7?1:0)
const cx=mix(45+shift,42,settle),cy=mix(39-rest+bob,51,sink)+R(sink*breath)+(depth===21?1:0)
const look=depth>4?0:tween(0,0,64,0,66,-2,77,-2,79,2,90,2,94,0,181,0,191,-2,201,-2,205,1,211,0,240,0)
const lid=depth>=10||depth===4?0:depth>=7||depth===3||depth===5?1:Math.min(...[22,56,65,81,93,121,151,174,183,184,185,186,187,204,230].map(n=>Math.abs(t-n)))
const up=rest>1&&depth<4?-1:1
// Robe, cream bib, and ears
oval(1,cx,58,24,16);oval(13,cx,58,22,14);oval(3,cx,55,17,14)
oval(7,cx,55,11,11);oval(9,cx,53,10,11)
function head(){
leaning=true;X=cx;Y=cy
for(let s of [-1,1]){
 let x=s*17,y=-17-(s===-1&&[73,74,77,195,196].includes(t)?2:0)
 oval(1,x,y,6,6);oval(8,x,y,5,5);oval(10,x,y-1,5,4);oval(3,x,y+1,4,4);oval(6,x,y+2,3,3)}
// Tapered cheeks, cream blaze and pointed masks
for(let s of [-1,1]){
 const side=(c: number, ...a: number[])=>poly(c,...a.map((v,i)=>i%2?v:v*s))
 side(1,0,-15,15,-12,21,-5,25,-1,23,-1,27,4,24,3,26,8,22,7,24,10,18,9,12,12,5,16,0,17)
 side(7,0,-14,14,-11,20,-4,22,-2,20,-2,24,2,21,1,24,6,20,5,22,8,17,7,10,11,4,15,0,15)
 side(9,0,-13,13,-11,19,-5,17,-5,22,0,19,-1,23,4,18,2,20,5,15,5,10,10,3,14,0,15)
 side(10,0,-10,5,-10,4,-4,4,9,9,7,15,5,12,8,5,13,0,14)
 side(8,0,-14,9,-12,4,-8,5,-10,2,-9,3,-11,1,-10,0,-11)
 side(2,8,-12,13,-12,17,-8,19,-3,16,-4,18,-1,15,-1,16,1,12,3,8,6,5,9,5,4,5,0,5,-5)
 side(3,8,-10,12,-11,16,-6,13,-7,15,-4,12,-5,6,1,6,-5)
 let x=s*10+R(look*.65),y=up-1
 if(depth>=10){
 path(1,x-4,0,x-2,2,x+2,2,x+4,0);line(1,x-2,1,x+2,1)
 line(5,x-2,3,x+2,3);line(24,s*14,4,s*17,4)
 }else if(lid===0){path(1,x-3,y,x,y+1,x+3,y);line(5,x-2,y+2,x+2,y+2)}
 else{
 let h=lid===1?2:4
 oval(1,x,y,3,h)
 if(h===4){
 oval(20,x+s,y,2,3);oval(1,x,y-1,2,3)
 line(21,x,y+3,x+s,y+3);dot(23,x+s*2,y+2)
 line(11,x-1,y-2,x,y-2);dot(11,x,y-1);dot(8,x+1,y+1)
 }else line(11,x-1,y-1,x,y-1)}
 path(9,s*7,-5-(rest>2?1:0),s*9,-7-(rest>2?1:0),s*12,-7-(rest>2?1:0),s*14,-5-(rest>2?1:0))
 path(8,s*13,5,s*17,3,s*20,4)
}
X+=R(look/2)
path(3,2,13,5,12,8,9);line(3,7,9,8,9)
if((depth===0&&t>=183&&t<=188)||(depth>=6&&depth<=10)){oval(1,0,13,2,2);line(24,-1,14,1,14)}
oval(1,0,9,4,2);line(1,-2,11,2,11);line(1,-1,12,1,12)
line(4,-3,9,2,8);line(6,-2,8,0,8);dot(10,-2,8)
X=cx
// Soft cone with a lagging tip
Y+=mix(R(.6*sin(t*Math.PI/10)),1+R(.7*breath),sink)
let tip=mix(R(1.3*sin(t*Math.PI/12))+(hop?2:0),3+R(Math.sin(clock*Math.PI/24-.8)),sink)
poly(1,-20,-11,-15,-20,-7,-27,4,-31,12,-31,17,-29,24,-22,29,-21+tip,32,-15+tip,30,-10+tip,27,-8+tip,27,-14+tip,24,-15+tip,18,-13,14,-16,17,-10)
poly(14,-18,-12,-13,-20,-6,-26,5,-30,12,-30,16,-28,23,-21,28,-20+tip,30,-15+tip,29,-12+tip,28,-16+tip,24,-17+tip,19,-15,11,-21,14,-13)
poly(15,-13,-21,-5,-26,5,-29,12,-29,17,-25,22,-20,16,-21,10,-25,12,-21,2,-23,-4,-22)
path(17,-10,-20,-3,-27,5,-29,11,-29)
poly(12,4,-26,11,-19,13,-17,8,-20,1,-21,8,-21)
path(12,17,-24,20,-19,24,-19,28,-20+tip)
poly(12,-15,-18,-6,-21,1,-20,-7,-19,-13,-16)
poly(12,-18,-13,-10,-17,1,-18,13,-16,16,-10)
oval(1,17,-16,6,6);oval(8,17,-16,5,5);oval(10,17,-17,5,4)
oval(3,17,-15,4,4);oval(6,17,-14,3,3)
poly(1,-26,-6,-23,-11,-12,-16,-3,-17,6,-17,16,-14,23,-10,26,-6,25,-3,20,-5,13,-9,5,-11,-5,-11,-14,-9,-22,-5,-25,-3)
poly(14,-24,-7,-21,-11,-12,-15,-3,-16,6,-16,15,-13,22,-9,24,-6,14,-10,6,-12,-5,-12,-15,-10)
path(16,-21,-11,-12,-15,-3,-16,5,-16,12,-14)
path(17,-18,-12,-12,-14,-7,-15)
poly(1,7,-24,9,-19,14,-17,9,-15,7,-10,5,-15,0,-17,5,-19)
poly(21,7,-22,8,-18,12,-17,8,-16,7,-12,6,-16,2,-17,6,-18)
path(23,7,-21,7,-17,4,-17);dot(11,7,-17)
if(!depth&&t%60<6)star(8,-19,3-Math.abs(2-t%60),23)
X=Y=0;leaning=false
}
if(!depth)head()
// Bound journal, gilded page edges and ribbon
poly(1,11,58,46,59,83,58,89,70,87,72,55,73,51,75,44,75,40,73,8,72,6,70)
poly(13,12,59,47,62,82,59,87,70,54,71,50,73,44,73,40,71,8,70)
path(16,9,70,40,71,44,73,50,73,54,71,86,70)
for(let s of [-1,1]){
const page=(c: number, ...a: number[])=>poly(c,...a.map((v,i)=>i%2?v:47+s*v))
page(1,0,60,9,56,29,54,34,55,38,68,36,70,12,70,0,73)
page(20,1,61,10,57,32,56,36,68,12,69,1,71)
page(8,1,61,10,57,32,56,36,67,11,68,2,70)
page(7,1,61,10,57,32,56,35,65,11,66,1,69)
page(10,1,61,10,57,32,56,35,64,11,65,1,68)
page(9,1,62,9,59,16,58,11,63,1,67)
path(6,47+s*3,69,47+s*12,67,47+s*29,67)
}
poly(25,24,65,29,65,27,75,25,73,22,75)
poly(27,25,65,28,65,26,72,24,71)
for(let i=0;i<3;i++){
 let y=59+2*i
 path(6,28-i,y,36,y,41-i,y+1)
}
const nib=mix(writing?cx+12+stroke:cx+15,56,lay)
const level=mix(writing?60+[0,-1,0,-1,0,-1,0,-1,0,-1,0,-2][phase]+(phase>6?2:0):tween(0,55,61,58,68,52,82,52,93,55,100,51,106,59,164,56,170,49,193,52,204,49,214,59,239,58)+bob,66,lay)
for(let i=0;i<3;i++){
 let y=59+i*2
 let end=i===2?t<61?55+Math.floor(t/5):t<107?67:t<164?55+Math.floor((t-107)/4):t<215?69:55:70-i*2
 path(6,52,y+1,55,y,Math.max(55,end),y)
}
if(writing&&!depth)line(3,nib-2,level,nib,level)
if(depth){
 if(sink>.7)oval(7,42,64,12,3)
 head()
}
// left paw rests on the page, lifts to rub one eye
function paw(x: number, y: number) {
 oval(1,x,y,6,4);oval(3,x,y-1,5,3);line(4,x-2,y-3,x+2,y-3)
 for(let i of [-3,0,3]){line(1,x+i-1,y+1,x+i-1,y+3);line(8,x+i,y+2,x+i,y+3)}}
let rub=tween(0,0,176,0,181,13,183,14,185,12,187,14,191,0,240,0)
let lx=25+R(shift*.7)+R(rub*.55),ly=57-rub-(hop?1:0)
lx=mix(lx,23,settle);ly=mix(ly,60,settle)
if(rub>1&&depth<3){oval(1,lx-3,ly+5,5,6);oval(3,lx-3,ly+5,4,5)}
paw(lx,ly)
// Quill shaft and amber feather
let tilt=writing?2-R(stroke*.65):R(2*sin(t*.24))
X=nib;Y=level
let q=Math.min(90-nib,19+tilt+(writing?0:3))
// Rotate the quill vertices before rasterizing so the edges remain on grid.
const quill=(draw: (c: number, ...a: number[]) => void, c: number, ...points: number[])=>{
 const a=lay*.78
 for(let i=0;i<points.length;i+=2){
 const x=points[i],y=points[i+1]
 points[i]=R(x*Math.cos(a)-y*Math.sin(a))
 points[i+1]=R(x*Math.sin(a)+y*Math.cos(a))}
 draw(c,...points)
}
quill(poly,1,0,0,4,-9,5,-14,10,-23,q-4,-24,q+3,-26,q+2,-19,q-1,-16,q-4,-15,q-3,-13,10,-8,6,-7)
quill(poly,20,6,-10,6,-14,11,-19,q-3,-23,q+2,-25,q,-19,q-4,-16,q-6,-16,q-5,-14,9,-10)
quill(poly,22,6,-12,8,-18,12,-20,q+1,-24,14,-20,10,-17,12,-17)
quill(path,23,8,-17,11,-22,q-1,-23)
quill(path,19,3,-5,10,-15,q-1,-22)
quill(path,21,2,-3,10,-14,q-2,-21)
dot(1,0,0);dot(1,1,-1)
X=Y=0
let px=mix(nib+8,65,settle),py=mix(level-6,57,settle)
oval(1,px+3,py+1,6,5);oval(3,px+3,py+1,5,4)
paw(px,py)
path(1,px-5,py,px-2,py-1,px+1,py-1)
// idea and ink glints
if(!depth)for(let [a,x,y] of [[70,13,23],[94,76,16],[98,83,22],[103,80,11],[148,15,38],[194,11,29],[211,76,20],[217,85,27],[38,9,36]]){
 let age=t-a
 if(age>=0&&age<10)star(x,y-(age>>1),Math.min(age,10-age,3),dark?22:20)}
// Two little drifting pixel snores.
if(depth===24)for(let k of [0,24]){
 const age=(clock+k)%48
 if(age>36)continue
 let x=18-R(age*.32)+R(1.6*sin(age*.24)),y=28-R(age*.69)
 let n=age<5||age>31?2:age<16?3:5
 let ink=dark?18:14
 path(ink,x,y,x+n,y,x,y+n,x+n,y+n)
 if(n===5){line(ink,x,y+1,x+n-1,y+1);line(ink,x+1,y+n-1,x+n,y+n-1)}
}
if(dark){
 let mask=buf.slice()
 for(let i=W;i<buf.length-W;i++)if(!mask[i]&&(mask[i-1]===1||mask[i+1]===1||mask[i-W]===1||mask[i+W]===1))buf[i]=32
}
return buf}

/** Draw a picture on a canvas of ART_W by ART_H pixels. Index 0 stays clear. */
export function paint(ctx: CanvasRenderingContext2D, image: ImageData, t: number, dark: boolean, depth = 0, clock = 0): void {
  const p = frame(t, dark, depth, clock), data = image.data;
  for (let i = 0; i < p.length; i++) {
    const rgb = colors[p[i]], j = i * 4;
    data[j] = rgb >> 16;
    data[j + 1] = (rgb >> 8) & 255;
    data[j + 2] = rgb & 255;
    data[j + 3] = p[i] ? 255 : 0;
  }
  ctx.putImageData(image, 0, 0);
}
