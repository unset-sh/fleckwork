import type {RenderInput} from './types.ts';

export type InkMode = 'auto' | 'shadows' | 'highlights';

// Measure contrast before the existing density and diffusion stages. Transparent
// margins contribute neither luminance nor weight to the neighbourhood averages.
export function inkMap(rgba:RenderInput['rgba'],width:number,height:number,mode:InkMode,light?:Float32Array,reverse?:{tones:Float32Array;darkPaper:boolean}){
  const stride=width+1;
  const sums=new Float64Array(stride*(height+1));
  const squares=mode==='auto'?new Float64Array(sums.length):null;
  const weights=new Float64Array(sums.length);
  const values=new Float32Array(width*height);
  const histogram=new Float64Array(256);
  let lowest=1,highest=0;
  let firstPixel=-1,solid=true;
  let left=width,right=-1,top=height,bottom=-1;
  for(let y=0;y<height;y++){
    let sum=0,weight=0,square=0;
    for(let x=0;x<width;x++){
      const i=y*width+x,j=i*4,k=(y+1)*stride+x+1;
      const alpha=rgba[j+3]/255;
      if(alpha){
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      values[i]=(.2126*rgba[j]+.7152*rgba[j+1]+.0722*rgba[j+2])/255;
      histogram[Math.round(values[i]*255)]+=alpha;
      if(alpha){
        if(firstPixel<0)firstPixel=j;
        if(rgba[j]!==rgba[firstPixel]||rgba[j+1]!==rgba[firstPixel+1]||rgba[j+2]!==rgba[firstPixel+2])solid=false;
        lowest=Math.min(lowest,values[i]);
        highest=Math.max(highest,values[i]);
      }
      sum+=values[i]*alpha;
      weight+=alpha;
      if(squares){
        square+=values[i]*values[i]*alpha;
        squares[k]=squares[k-stride]+square;
      }
      sums[k]=sums[k-stride]+sum;
      weights[k]=weights[k-stride]+weight;
    }
  }
  const total=weights[weights.length-1];
  if(!total)return new Float32Array(values.length);
  const mean=sums[sums.length-1]/total;
  // A single-colour cutout has no internal contrast. Use its alpha as the stencil.
  if(mode==='auto' && solid && total<values.length){
    for(let i=0;i<values.length;i++)values[i]=rgba[i*4+3]/255;
    light?.set(values);
    reverse?.tones.set(values);
    return values;
  }
  // Ignore isolated highlights and shadows when setting the tonal range.
  const percentile=(fraction:number)=>{
    let remaining=total*fraction;
    for(let bin=0;bin<256;bin++){
      remaining-=histogram[bin];
      if(remaining<=0)return bin/255;
    }
    return 1;
  };
  const low=mode==='auto'?percentile(.02):0;
  const high=mode==='auto'?percentile(.98):1;
  const spread=high-low;
  // When a small subject falls outside both percentiles, use the extrema
  // for polarity only. For balanced scenes use the overall brightness.
  const midpoint=spread>.04?(low+high)/2:(lowest+highest)/2;
  const balanced=Math.abs(mean-midpoint)<.04*Math.max(.1,spread);
  const shadows=mode==='shadows'||(mode==='auto'&&(balanced?mean>=.5:mean>=midpoint));
  if(reverse)reverse.darkPaper=shadows;
  const polarity=shadows?1:-1;
  // Bound the gain on flat scenes. Concentrated peaks (e.g. a pale logo
  // against paper) can tolerate more expansion than a gradual tonal ramp.
  let peaks=0;
  for(let bin=0;bin<256;bin++){
    if(Math.min(Math.abs(bin-low*255),Math.abs(bin-high*255))<=2)peaks+=histogram[bin];
  }
  const concentration=Math.max(0,Math.min(1,(peaks/total-.45)/.45));
  const floor=spread>.025 ? .35-.23*concentration : .35;
  const gain=1/Math.max(floor,spread);
  const span=Math.min(right-left+1,bottom-top+1);
  const strokes=fineStrokes(values,rgba,width,height,shadows,span);
  // Differences between neighbouring colours survive even when their luma is similar.
  const boundary=(i:number,j:number)=>{
    if(!rgba[j+3])return 0;
    return Math.max(Math.abs(rgba[i]-rgba[j]),Math.abs(rgba[i+1]-rgba[j+1]),Math.abs(rgba[i+2]-rgba[j+2]))*rgba[j+3]/65025;
  };
  const radius=Math.max(2,Math.round(span*.065));
  // Gradually enable local mapping on scenes with a broad tonal range.
  // Narrow-range inputs already receive a global contrast boost.
  const dynamicRange=Math.max(0,Math.min(1,(spread-.15)/.35));
  const area=Math.max(2,Math.round(span*.032));
  const small=Math.max(1,Math.round(span*.006));
  const average=(x:number,y:number,radius:number,table=sums)=>{
    const x0=Math.max(0,x-radius),x1=Math.min(width,x+radius+1);
    const y0=Math.max(0,y-radius)*stride,y1=Math.min(height,y+radius+1)*stride;
    const sum=table[y1+x1]-table[y0+x1]-table[y1+x0]+table[y0+x0];
    const weight=weights[y1+x1]-weights[y0+x1]-weights[y1+x0]+weights[y0+x0];
    return sum/weight;
  };
  for(let i=0;i<values.length;i++){
    const alpha=rgba[i*4+3]/255;
    if(!alpha){values[i]=0;continue;}
    const x=i%width,y=Math.floor(i/width);
    // A broad neighbourhood recovers shading, a smaller one follows curves
    // and suppresses isolated texture regardless of the edge orientation.
    const local=average(x,y,radius),near=average(x,y,small);
    const strength=(shadows?high-values[i]:values[i]-low)*gain;
    const detail=polarity*(local-near)*gain;
    const fine=polarity*(near-values[i])*gain;
    const j=4*i;
    if(light){
      // On a dark ground, use positive luminance even when Auto chooses
      // shadow ink for plain text. Share the same local contrast and strokes.
      const peak=Math.max(rgba[j],rgba[j+1],rgba[j+2])/255;
      const intensity=.62*values[i]+.38*peak;
      const texture=.42*(near-local)+.48*(values[i]-near);
      const coverage=.92*intensity**.43+texture;
      // Dark ridges cut through bright fields. Avoid punching holes in
      // shaded faces and other already dark areas.
      const stroke=shadows ? coverage*(1-strokes[i]*Math.min(1,intensity*intensity*1.7))
        : Math.max(coverage,strokes[i]);
      light[i]=Math.max(0,Math.min(1,stroke))*alpha;
    }
    const edge=Math.max(x?boundary(j,j-4):0,x+1<width?boundary(j,j+4):0,
      y?boundary(j,j-width*4):0,y+1<height?boundary(j,j+width*4):0);
    let mapped=(strength-.21)*1.18+detail*.95+fine*1.25;
    if(squares && dynamicRange>0){
      const center=average(x,y,area);
      const deviation=Math.sqrt(Math.max(0,average(x,y,area,squares)-center*center));
      const base=(shadows?high-center:center-low)*gain;
      const delta=(center-values[i])*polarity;
      // A small floor prevents tiny variations in smooth regions from
      // becoming full-strength texture. Keep the direction of the ink.
      const normalized=delta/(deviation+.012);
      const target=.18+.40*base+.61*normalized;
      // Prefer the global curve for midtones and strong boundaries.
      const exposure=Math.min(1,.18+Math.abs(base-.5)*2);
      // Deep shadows need more lift than bright, textured backgrounds.
      const lift=Math.min(1,.18+Math.max(0,.55-center)*2+Math.max(0,base-.4)*2);
      const blend=dynamicRange*lift*exposure*Math.min(.94,deviation*85)*Math.max(0,1-deviation*3.2);
      // Estimate coherent variation by removing the variance at the
      // smallest scale. Fine grain alone should not trigger local gain.
      const noise=Math.sqrt(Math.max(0,average(x,y,small,squares)-near*near));
      const signal=Math.sqrt(Math.max(0,deviation*deviation-noise*noise));
      const confidence=Math.min(1,signal/(noise+.005));
      mapped+=(target-mapped)*blend*confidence;
      // Reduce weak ink before adding the separately detected edges and strokes.
      const background=Math.max(0,1-Math.max(0,base)/.5);
      mapped-=dynamicRange*background*(.13+.18*(1-confidence));

      // Only lift deep shadows when larger-scale structure supports them.
      // Use the smoothed value here so a single noisy pixel cannot set the tone.
      if(center<.18 && signal>.002){
        const broad=Math.sqrt(Math.max(0,average(x,y,radius,squares)-local*local));
        const structure=Math.min(1,Math.max(0,broad-.006)*165);
        const shadowConfidence=Math.min(1,(signal-.002)*360)*Math.min(1,signal/(noise+.001));
        const recovery=dynamicRange*(1-center/.18)*structure*shadowConfidence;
        const contrast=polarity*(center-near)/(deviation+.003);
        const recovered=.41+.18*base+.78*contrast;
        mapped+=Math.max(0,recovered-mapped)*recovery;
      }
    }
    const tone=Math.max(0,Math.min(1,mapped));
    const contour=Math.max(0,Math.min(.75,(detail-.075)*2));
    const density=tone**1.65;
    // Increase midtone coverage while leaving both endpoints and their
    // slopes intact. Sparse highlights and gaps in shadows stay distinct.
    const ink=mode==='auto' ? density+1.65*(density*(1-density))**2 : density;
    const coverage=Math.max(strokes[i],contour,ink,Math.min(.9,(edge-.10)*2.2));
    // Reverse the continuous signal before sampling. Preserve transparent
    // margins and let the destination font fit edges and diffuse errors anew.
    if(reverse){
      // Restore gradations where the original background was clipped to blank.
      const luminance=shadows ? values[i] : 1-values[i];
      const base=Math.min(1,Math.max(0,luminance-.4*detail-.5*fine));
      reverse.tones[i]=(1-coverage)**1.35*(.48+.52*base**1.45)*alpha;
    }
    values[i]=coverage*alpha;
  }
  return values;
}

// Look for narrow strokes that persist along a direction. Compare against
// both flanks so a single step edge or a smooth gradient cannot make a line.
function fineStrokes(luma:Float32Array,rgba:RenderInput['rgba'],width:number,height:number,shadows:boolean,span:number){
  const result=new Float32Array(luma.length);
  const polarity=shadows?1:-1;
  const radius=Math.min(48,Math.max(8,Math.round(span/21)));
  const margin=Math.max(2,Math.round(span/250));
  const inset=radius+margin;
  if(span<=2*inset)return result;
  for(const vertical of [true,false]){
    const along=vertical?width:1,across=vertical?1:width;
    const ridges=new Float32Array(luma.length);
    const flank=margin*across;
    for(let y=margin;y<height-margin;y++)for(let x=margin;x<width-margin;x++){
      const i=y*width+x;
      if(!rgba[4*(i-flank)+3]||!rgba[4*(i+flank)+3])continue;
      const a=(luma[i-flank]-luma[i])*polarity;
      const b=(luma[i+flank]-luma[i])*polarity;
      // Cap the contribution of a single dark pixel so isolated specks cannot dominate.
      ridges[i]=Math.max(0,Math.min(a,b,.021))*rgba[i*4+3]/255;
    }
    // Compare each path to its surroundings before voting for a direction.
    const votes=new Float32Array(luma.length);
    for(let i=flank;i<votes.length-flank;i++){
      votes[i]=ridges[i]-.72*(ridges[i-flank]+ridges[i+flank]);
    }
    const slopes=Math.min(radius,32);
    const paths=Array.from({length:2*slopes+1},(_,k)=>
      Int32Array.from({length:2*radius+1},(_,j)=>{
        const distance=j-radius;
        return distance*along+Math.round(distance*(k-slopes)/slopes)*across;
      }));
    // Sample both halves sparsely to bound the cost of the direction search.
    const step=Math.max(1,Math.floor(radius/13));
    const samples=Math.ceil(radius/step);
    for(let y=inset;y<height-inset;y++)for(let x=inset;x<width-inset;x++){
      const i=y*width+x;
      if(ridges[i]<.006)continue;
      let best=0,direction=paths[0];
      for(const path of paths){
        let left=0,right=0;
        for(let k=0;k<radius;k+=step){
          left+=votes[i+path[k]];
          right+=votes[i+path[2*radius-k]];
        }
        const score=(.35*(left+right)+.3*Math.min(left,right))/samples;
        if(score>best){best=score;direction=path;}
      }
      if(best<.007)continue;
      // Verify the winning direction at full resolution. Short extrema in
      // textured regions rarely persist through both ends of a long path.
      let support=0,first=0,last=0;
      const third=Math.floor(direction.length/3);
      for(let k=0;k<direction.length;k++){
        const vote=votes[i+direction[k]];
        support+=vote;
        if(k<third)first+=vote;
        if(k>=direction.length-third)last+=vote;
      }
      const score=.75*support/direction.length+.25*Math.min(first,last)/third;
      const strength=Math.min(1,(score-.0095)*300);
      if(strength<=0)continue;
      // Only bridge small gaps between observed points. Do not project
      // a stroke past its last supporting pixel.
      let previous=-1;
      for(let k=0;k<direction.length;k++){
        const j=i+direction[k];
        if(ridges[j]<.002)continue;
        result[j]=Math.max(result[j],strength*Math.min(1,ridges[j]*160+.26));
        if(previous>=0 && k-previous<=2*margin){
          for(let gap=previous+1;gap<k;gap++){
            const pixel=i+direction[gap];
            result[pixel]=Math.max(result[pixel],strength*.38);
          }
        }
        previous=k;
      }
    }
  }
  return result;
}
