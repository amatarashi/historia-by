import {env,InferenceSession,Tensor} from 'onnxruntime-web/wasm';
import alphabet from '../../../assets/ocr/alphabet.json';
import type {PrintBox} from './sheet';

env.wasm.numThreads=1;
env.logLevel='error';
type Line={x:number;y:number;width:number;height:number;slope:number};
const canvas=new OffscreenCanvas(1,1);
const ctx=canvas.getContext('2d',{willReadFrequently:true})!;

async function infer(session:InferenceSession,detect:boolean,sample?:ImageData,sharpen=true){
  const {width:w,height:h}=canvas;
  const pixels=(sample??ctx.getImageData(0,0,w,h)).data;
  if(!detect&&sharpen){
    // Enhance local contrast of small letter strokes after resampling to
    // the model's line height. Keep the colour input for page detection.
    const stride=w*4;
    const src=pixels.slice();
    for(let i=stride*3;i<src.length-stride*3;i+=4){
      if(i%stride<12||i%stride>=stride-12)continue;
      const gray=src[i+1];
      const average=(src[i-11]+src[i+13]+src[i-stride*3+1]+src[i+stride*3+1])/4;
      pixels[i]=pixels[i+1]=pixels[i+2]=gray+(gray-average)*.75;
    }
  }
  const n=w*h,buffer=new Float32Array(3*n);
  for(let c=0;c<3;c++){
    const mean=detect?[.485,.456,.406][c]:.5;
    const std=detect?[.229,.224,.225][c]:.5;
    for(let i=0;i<n;i++)buffer[c*n+i]=(pixels[i*4+2-c]/255-mean)/std;
  }
  const input=new Tensor('float32',buffer,[1,3,h,w]);
  const result=await session.run({[session.inputNames[0]]:input});
  return result[session.outputNames[0]];
}

// The detector outputs a probability map of the inner parts of print lines.
// Recover the direction of each connected region from its pixel coordinates.
function lines(map:Float32Array,w:number,h:number){
  const stack=new Int32Array(w*h),found:Line[]=[];
  const offsets=[-1,1,-w,w,-w-1,-w+1,w-1,w+1];
  for(let i=0;i<map.length;i++){
    if(map[i]<.3)continue;
    let count=1,left=w,right=0,x=0,y=0,xx=0,xy=0,score=map[i];
    stack[0]=i;map[i]=0;
    for(let j=0;j<count;j++){
      const p=stack[j],u=p%w,v=Math.floor(p/w);
      left=Math.min(left,u);right=Math.max(right,u);
      x+=u;y+=v;xx+=u*u;xy+=u*v;
      for(const d of offsets){
        const q=p+d;
        if(map[q]>=.3&&Math.abs(q%w-u)<=1){
          stack[count++]=q;score+=map[q];map[q]=0;
        }
      }
    }
    const width=right-left+1;
    if(count<10||width<5||score/count<.54)continue;
    x/=count;y/=count;
    let slope=(xy/count-x*y)/(xx/count-x*x);
    if(Math.abs(slope)>.4||width<20)slope=0;
    let low=Infinity,high=-Infinity;
    for(let j=0;j<count;j++){
      const p=stack[j],dy=Math.floor(p/w)-(p%w-x)*slope;
      low=Math.min(low,dy);high=Math.max(high,dy);
    }
    const height=high-low+1;
    if(height<2||width<height*.6)continue;
    found.push({x:(left+right)/2,y:(low+high)/2+slope*((left+right)/2-x),slope,width,height});
  }
  if(found.length>240)throw Error('Use full-page OCR for dense pages');
  found.sort((a,b)=>a.y-b.y);
  // Captions under a row of portraits can differ by a few pixels in height.
  const ordered:Line[]=[];
  for(let i=0;i<found.length;){
    const first=found[i];
    let end=i+1;
    while(end<found.length&&found[end].y-first.y<Math.min(first.height,found[end].height)*.65)end++;
    ordered.push(...found.slice(i,end).sort((a,b)=>a.x-b.x));
    i=end;
  }
  return ordered;
}

function decode(output:Tensor){
  const classes=output.dims[2],data=output.data as Float32Array;
  if(classes!==alphabet.length)throw Error('Unexpected OCR alphabet '+classes);
  let text='',total=0,previous=0;
  for(let i=0;i<data.length;i+=classes){
    let best=0;
    for(let j=1;j<classes;j++)if(data[i+j]>data[i+best])best=j;
    if(best&&best!==previous){text+=alphabet[best];total+=data[i+best];}
    previous=best;
  }
  return {text:text.trim(),confidence:total/Math.max(1,text.length)};
}

async function recognize(image:ImageBitmap,[det,rec]:InferenceSession[]){
  const ratio=Math.min(1,1216/Math.max(image.width,image.height));
  const w=canvas.width=Math.max(32,32*Math.round(image.width*ratio/32));
  const h=canvas.height=Math.max(32,32*Math.round(image.height*ratio/32));
  ctx.drawImage(image,0,0,w,h);
  const detected=await infer(det,true);
  const regions=lines(detected.data as Float32Array,w,h);
  const boxes:PrintBox[]=[];
  let total=0,length=0;
  for(const line of regions){
    const height=line.height*2, width=line.width+line.height*1.6;
    const scale=48/height;
    canvas.width=Math.max(64,Math.min(2560,Math.ceil(width*scale/8)*8));canvas.height=48;
    function drawLine(span:number){
      ctx.setTransform(1,0,0,1,0,0);
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,48);
      ctx.translate(canvas.width/2,24);
      ctx.scale(canvas.width/span,scale);
      ctx.rotate(-Math.atan(line.slope));
      ctx.drawImage(image,-line.x,-line.y,w,h);
    }
    drawLine(width);
    // The white mask over an illustration can look like a large text region.
    // Require actual strokes in the crop before asking the recognizer to read it.
    const crop=ctx.getImageData(0,0,canvas.width,48);
    const levels=new Uint32Array(256);
    for(let i=1;i<crop.data.length;i+=4)levels[crop.data[i]]++;
    const percentile=(fraction:number)=>{
      let remaining=canvas.width*48*fraction;
      for(let i=0;i<256;i++)if((remaining-=levels[i])<=0)return i;
      return 255;
    };
    const ink=percentile(.01),paper=percentile(.8);
    if(paper-ink<24)continue;
    // Recover faint printed lines using their own paper and ink levels.
    if(paper-ink<115){
      const gain=215/(paper-ink);
      for(let i=1;i<crop.data.length;i+=4)crop.data[i]=250-(paper-crop.data[i])*gain;
    }
    let r=decode(await infer(rec,false,crop));
    // Retry uncertain lines without sharpening and with a slightly wider
    // horizontal margin to recover clipped first and last letters.
    if(r.confidence<.89&&width>height*3){
      drawLine(width+2*Math.min(line.height*.45,line.width*.04));
      const alternate=decode(await infer(rec,false,undefined,false));
      if(alternate.confidence>r.confidence&&alternate.text.length>=r.text.length*.9)r=alternate;
    }
    if(!r.text||r.confidence<.45)continue;
    const x=Math.max(0,line.x-width/2),y=Math.max(0,line.y-height/2);
    boxes.push([Math.round(x*10000/w),Math.round(y*10000/h),Math.round(Math.min(w-x,width)*10000/w),
      Math.round(Math.min(h-y,height)*10000/h),r.text]);
    total+=r.confidence*r.text.length;length+=r.text.length;
  }
  return {text:boxes.map(b=>b[4]).join('\n'),boxes,confidence:100*total/Math.max(1,length)};
}

let models:Promise<InferenceSession[]>;
self.onmessage=async({data}:MessageEvent<{root:string;image:ImageBitmap}>)=>{
  const {root,image}=data;
  try{
    env.wasm.wasmPaths=root;
    models??=Promise.all(['det','rec'].map(name=>InferenceSession.create(root+name+'.onnx',{executionProviders:['wasm'],logSeverityLevel:3})));
    const sessions=await models;
    self.postMessage(await recognize(image,sessions));
  }catch(e){self.postMessage({error:String(e)});}
  finally{image.close();}
};
