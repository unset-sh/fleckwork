<script lang="ts">
  import { choices, defaults, channels, linear, symbols, grading, offsetPixels, colourCells } from './lib/studio.ts';
  import {calibrate,textMetrics,continuousText,smoothText,universalText,refineText,supportsJoining,matchText,textModes,styles,fonts,fontStack,type TextMode,type TextStyle,type TextFont} from './lib/plain.ts';
  import InkControls from './InkControls.svelte';
  import {darkPaper,initialInk,masksForText,sampleInk,colourGrid,type Depth} from './lib/ink.ts';
  import {inkSVG} from './lib/inkExport.ts';
  import Dimensions from './Dimensions.svelte';
  import {geometry} from './lib/geometry.ts';
  import {automatic,centred,fit,fitDestination,textRows,textRowHeight,columnCapacity,gridDimensions,resize,samplingSize,type DensityMode,type SizeChoice} from './lib/size.ts';
  import { adjustPhoto, initial, sliders, type Settings } from './lib/settings.ts';
  import { onMount, tick } from 'svelte';
  import { buildFontMasks, FONT_FAMILY } from './lib/font.ts';
  import { decodeImage } from './lib/image.ts';
  import type { DecodedImage } from './lib/image.ts';
  import { BACKGROUNDS, characterGrid, drawAvatar, encodePNG, drawBraille, exportSVG, downloadBlob } from './lib/export.ts';
  import type { ExportOptions } from './lib/export.ts';
  import { isRenderResponse, isShadeLevels, SHADE_LEVELS } from './lib/types.ts';
  import type { Background, BrailleImage, ExportFormat, RenderRequest, ShadeLevels } from './lib/types.ts';

  let picker = $state<HTMLInputElement>();
  let canvas = $state<HTMLCanvasElement>();
  let originalCanvas = $state<HTMLCanvasElement>();
  const tabs = ['Characters', 'Image', 'Rendering', 'Background'] as const;
  type Tab = typeof tabs[number];
  let tab = $state<Tab>('Characters');
  let linked = $state(true);
  let adjustedCanvas = $state<HTMLCanvasElement>();

  function navigateTabs(event: KeyboardEvent) {
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 :
      event.key === 'ArrowRight' ? (index+1)%tabs.length :
      event.key === 'ArrowLeft' ? (index+tabs.length-1)%tabs.length : -1;
    if (next < 0) return;
    event.preventDefault();
    tab = tabs[next];
    document.getElementById('tab-'+tab)?.focus();
  }

  const groups:Record<Tab,string[]> = {
    Characters:['diameter','variable','softness','weight','gapX','gapY'],
    Image:['exposure','gamma','shadows','highlights','black','white','vibrance','temperature','noise','contrast','brightness','saturation','edges'],
    Rendering:['density','minimum','maximum','adaptive','offsetX','offsetY','dither'],
    Background:['ink','levels']
  };
  const defaultBrailleWeight=240;
  let brailleWeight=$state(defaultBrailleWeight);
  let settings = $state({...initial});
  let studio = $state({...defaults});
  let curves = $state(linear());
  let channel = $state(0);
  let tones = $state.raw<Float32Array>();
  let compare = $state(50);
  let comparison = $state<HTMLCanvasElement>();
  const sizes = [32,64,128,460];
  const thumbs:HTMLCanvasElement[] = $state([]);
  let drawn = $state.raw<{width:number; height:number} >();
  let large = $state(false);

  function adjust(key:keyof Settings,value:number){
    if(key==='weight' && useBrailleWeight)brailleWeight=value;
    else settings[key]=value;
    if(linked && (key==='gapX'||key==='gapY')) settings.gapX=settings.gapY=value;
    if(key==='minimum') settings.maximum=Math.max(settings.maximum,value);
    if(key==='maximum') settings.minimum=Math.min(settings.minimum,value);
    void convert();
  }

  function visible(key:keyof Settings,name:Tab){
    if(!groups[name].includes(key))return false;
    if(['diameter','variable'].includes(key))return raster && studio.alphabet==='Braille' && studio.shape!=='Font';
    if(['ink','softness'].includes(key))return raster;
    if(key==='levels')return studio.palette==='Limited';
    return key!=='dither'||studio.algorithm!=='None';
  }
  function resetTab(){
    for(const [key] of sliders) if(groups[tab].includes(key)) settings[key]=initial[key];
    if(tab==='Characters'){
      brailleWeight=defaultBrailleWeight;
      characterSize=4; colorStrength=100; linked=true; densityMode='visual';
      Object.assign(studio,{shape:defaults.shape,alphabet:defaults.alphabet,symbols:defaults.symbols});
    }
    if(tab==='Image') curves=linear();
    if(tab==='Rendering'){inkMode='auto';shades=256;studio.algorithm=defaults.algorithm;}
    if(tab==='Background'){
      background='light';
      const {paper,customPaper,low,high,palette,blend}=defaults;
      Object.assign(studio,{paper,customPaper,low,high,palette,blend});
    }
    void convert();
  }
  function options():ExportOptions{
    return {...settings,weight:dotWeight,background,tones,ramp:symbols(studio),shape:raster?studio.shape:'Font',
      paper:paperColour,blend:raster?studio.blend:'Normal',
      ink:raster?settings.ink:100,softness:raster?settings.softness:0,scale};
  }
  const scale = 2;
  let densityMode = $state<DensityMode>('visual');
  let grid = $state(automatic());
  let pixels = $state(automatic());
  const pixelLimit={width:4096,height:4096};
  let framing = $state<'fit'|'fill'>('fit');
  const cover = $derived(framing === 'fill');
  let avatarSize = $state(460);
  let inkMode = $state<'auto'|'shadows'|'highlights'|'original'>('auto');
  let characterSize = $state(4);
  let colorStrength = $state(100);
  let shades = $state<ShadeLevels>(256);
  let background = $state<Background>('light');
  let format = $state<ExportFormat>('png');
  const raster = $derived(format === 'png' || format === 'avatar');
  const monochrome=$derived(studio.palette==='Black and white');
  const useBrailleWeight=$derived(monochrome && studio.alphabet==='Braille' && (!raster || studio.shape==='Font'));
  const dotWeight=$derived(useBrailleWeight?brailleWeight:settings.weight);
  const lightInk=$derived.by(()=>{
    if(studio.customPaper){
      const [r,g,b]=[1,3,5].map(i=>parseInt(studio.paper.slice(i,i+2),16));
      return .2126*r+.7152*g+.0722*b<128;
    }
    return format==='avatar'||background==='dark'||(background==='transparent'&&dark);
  });
  const paperColour=$derived(studio.customPaper?studio.paper:
    monochrome && (format==='avatar'||background!=='transparent') ? (lightInk?'#000000':'#ffffff') : undefined);
  let previewPanel = $state<HTMLElement>();
  let phone = $state(false);
  let full = $state(false);
  let stageRect = $state<DOMRectReadOnly>();
  const phoneZoom = $derived(stageRect ? Math.min(1,stageRect.width/390,stageRect.height/844) : 1);

  async function toggleFull() {
    if (!previewPanel) return;
    if (full) {
      if (document.fullscreenElement === previewPanel) await document.exitFullscreen();
      full = false;
      return;
    }
    // Embedded browsers may only allow a viewport-sized preview.
    full = true;
    if (document.fullscreenEnabled) {
      try { await previewPanel.requestFullscreen(); }
      catch { /* Keep the in-page full screen layout. */ }
    }
  }

  let view = $state<'adaptive' | 'braille' | 'text' | 'colour' | 'compare' | 'adjusted' | 'original'>('braille');
  let source = $state.raw<DecodedImage | null>(null);
  const natural=$derived(source??{width:1,height:1});
  const target=$derived(fit(pixels,{width:natural.width*scale,height:natural.height*scale},pixelLimit));
  let textFont=$state<TextFont>('monospace');
  let destination=$state<'none'|'columns'|'pixels'>('none');
  let columnLimit=$state(80);
  let pixelWidth=$state(840);
  let fontSize=$state(13.6);
  const cell=$derived(geometry(characterSize,settings));
  const cellSize=$derived({width:cell.cellWidth,height:cell.cellHeight});
  const baseLayout=$derived(gridDimensions(grid,samplingSize(format==='avatar' ?
    {width:avatarSize,height:avatarSize} : target,scale,densityMode),cellSize));
  const defaultLineHeight=1.0;
  let lineHeight=$state<number>(defaultLineHeight);
  const autoRows=$derived(lineHeight>0 && (view==='text' || format==='text'));
  let pasteTarget=$state<'standard'|'github'>('standard');
  const github=$derived(pasteTarget==='github' && autoRows);
  const textSize=$derived(github?13.6:destination==='pixels'?fontSize:14);
  const metrics=$derived(textMetrics(textFont,textSize,studio.alphabet==='Custom'?studio.symbols:''));
  const advance=$derived(metrics.advance);
  const rowHeight=$derived(textRowHeight(github?'github':destination==='pixels'?'browser':'terminal',
    textSize,metrics.normal,lineHeight));
  const capacity=$derived(destination==='none'?Infinity:destination==='columns'?columnLimit:columnCapacity(pixelWidth,advance));
  const layout=$derived(fitDestination(baseLayout,cellSize,capacity));
  const frame=$derived(grid.linked ? (format==='avatar'?{width:1,height:1}:target) : baseLayout.working);
  const rowsForText=$derived(autoRows ? textRows(layout.counts.width,frame,advance,rowHeight,layout.limit.height) : layout.counts.height);
  let textResult=$state.raw<BrailleImage>();
  let plainPixels=$state.raw<Uint8ClampedArray>();
  const fitted=$derived(layout.counts.width<baseLayout.counts.width);
  const output=$derived(pixels.width || !grid.width ? target : {width:baseLayout.working.width*scale,height:baseLayout.working.height*scale});

  function setDestination(input:HTMLInputElement){
    const size=input.id==='destination-font-size';
    const current=size?fontSize:destination==='columns'?columnLimit:pixelWidth;
    const n=Number.isFinite(input.valueAsNumber)?input.valueAsNumber:current;
    const value=Math.max(+input.min,Math.min(+input.max,size?Math.round(n*10)/10:Math.round(n)));
    input.value=String(value);
    if(size)fontSize=value;
    else if(destination==='columns')columnLimit=value;
    else pixelWidth=value;
    void convert();
  }

  function changePixels(value:SizeChoice){
    const changed=value.width!==pixels.width || value.height!==pixels.height;
    pixels=value;
    if(changed) grid=automatic();
    void convert();
  }
  const hasImage = $derived(source !== null);
  let decoding = $state(false);
  let busy = $state(false);
  let exporting = $state(false);
  let dark = $state(false);
  let filename = $state('');
  let status = $state('');
  let error = $state('');
  let dragging = $state(false);
  let dragDepth = 0;
  let result = $state.raw<BrailleImage | null>(null);
  let worker: Worker | undefined;
  let controller: AbortController | undefined;
  let revision = $state(0);
  let completedRevision = $state(-1);
  let columns=$state(80);
  let rowsOverride=$state(0);
  let asciiOnly=$state(false);
  let useDepth=$state(false);
  let useVision=$state(false);
  const drawingColumns=$derived(Math.min(256,Math.max(1,Math.round(columns||80))));
  const drawingRows=$derived(Math.min(256,Math.max(1,Math.round(rowsOverride||drawingColumns*natural.height/natural.width*4/7))));
  const drawingRequest=$derived.by(()=>{
    if(view!=='adaptive'||!originalCanvas||!result||revision!==completedRevision||busy)return;
    return {canvas:originalCanvas,revision,columns:drawingColumns,rows:drawingRows,ascii:asciiOnly,
      dark:textDark,depth:useDepth,vision:useVision};
  });
  let drawing=$state.raw<{request:typeof drawingRequest;text:string;note:string}>();
  const readyDrawing=$derived(drawing?.request===drawingRequest?drawing:undefined);
  $effect(()=>{
    const request=drawingRequest;
    if(!request)return;
    const {canvas:sourceCanvas,columns,rows,ascii,dark,depth,vision}=request;
    const worker=new Worker(new URL('./workers/drawing.worker.ts',import.meta.url),{type:'module'});
    const fail=()=>{drawing={request,text:'',note:'Drawing failed. Try fewer columns or disable the optional models.'};worker.terminate();};
    worker.onerror=fail;
    worker.onmessage=({data}:MessageEvent<{text:string;failed:string[]}>)=>{
      if(request===drawingRequest)drawing={request,text:data.text,note:data.failed.length?
        data.failed.join(' and ')+' unavailable. Drawing completed without these models.':''};
      worker.terminate();
    };
    const timer=setTimeout(()=>{
      const ctx=document.createElement('canvas').getContext('2d');
      if(!ctx){fail();return;}
      const w=columns*4,h=rows*7;
      ctx.canvas.width=w;ctx.canvas.height=h;ctx.imageSmoothingQuality='high';
      const box=centred(sourceCanvas,{width:w,height:h},cover);
      ctx.drawImage(sourceCanvas,box.x,box.y,box.width,box.height);
      const raw=ctx.getImageData(0,0,w,h).data;
      const pixels=offsetPixels(adjustPhoto(grading(raw,w,settings,curves),w,settings),w,settings.offsetX,settings.offsetY);
      worker.postMessage({pixels,columns,rows,ascii,dark,depth,vision},[pixels.buffer]);
    },180);
    return ()=>{clearTimeout(timer);worker.terminate();};
  });
  const canDownload = $derived(result !== null && (view!=='adaptive'||!!readyDrawing?.text) && !busy && !exporting && revision === completedRevision);

  onMount(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)');
    const change = () => {
      dark = preference.matches;
      if (source && format !== 'avatar' && background === 'transparent') convert();
    };
    dark = preference.matches;
    preference.addEventListener('change', change);
    return () => {
      revision++;
      controller?.abort();
      worker?.terminate();
      preference.removeEventListener('change', change);
    };
  });

  $effect(() => {
    if (canvas && result && !busy && revision === completedRevision) {
      try {
        if (format === 'avatar') drawAvatar(canvas,result,{...options(),size:avatarSize,cover});
        else if(format==='png'||format==='svg'){
          const factor=Math.min(4,Math.max(2,Math.ceil(Math.max(output.width/result.width,output.height/result.height))));
          const artwork=drawBraille(document.createElement('canvas'),result,{...options(),scale:factor});
          const context=canvas.getContext('2d');
          if(!context)throw new Error('Cannot resize artwork.');
          resize(context,artwork,output,cover,paperColour ?? BACKGROUNDS[background]);
        } else drawBraille(canvas,result,{...options()});
        canvas.style.width = `${format==='avatar'?avatarSize:format==='text'?result.width:output.width}px`;
        drawn={width:canvas.width,height:canvas.height};
        for(const thumb of thumbs){
          const ctx=thumb?.getContext('2d');
          if(!ctx)continue;
          ctx.clearRect(0,0,thumb.width,thumb.height);
          ctx.imageSmoothingQuality='high';
          const side=Math.min(canvas.width,canvas.height);
          ctx.drawImage(canvas,(canvas.width-side)/2,(canvas.height-side)/2,side,side,0,0,thumb.width,thumb.height);
        }
      } catch {
        completedRevision = -1;
        error = 'The preview could not be drawn. Try opening the picture again.';
      }
    }
  });

  $effect(()=>{
    if(!drawn||!comparison||!canvas||!originalCanvas||!result||busy||view!=='compare')return;
    const ctx=comparison.getContext('2d');
    if(!ctx)return;
    comparison.width=drawn.width;comparison.height=drawn.height;
    comparison.style.width=canvas.style.width;
    const split=canvas.width*compare/100;
    const box=centred(originalCanvas,drawn,cover);
    ctx.drawImage(originalCanvas,box.x,box.y,box.width,box.height);
    ctx.clearRect(split,0,canvas.width-split,canvas.height);
    if(compare<100)ctx.drawImage(canvas,split,0,canvas.width-split,canvas.height,split,0,canvas.width-split,canvas.height);
    ctx.fillStyle='white';ctx.fillRect(split,0,2,canvas.height);
  });

  async function openFile(file: File | undefined): Promise<void> {
    if (!file) return;
    const ticket = ++revision;
    controller?.abort();
    worker?.terminate();
    controller = new AbortController();
    busy = true;
    decoding = true;
    error = '';
    status = 'Preparing image…';
    try {
      const image = await decodeImage(file, { signal: controller.signal, maxEdge: 768 });
      if (ticket !== revision) return;
      if (!originalCanvas) throw new Error('The preview is not ready. Please try opening the image again.');
      const context = originalCanvas.getContext('2d');
      if (!context) throw new Error('This browser cannot display the original image.');
      source = image;
      filename = file.name;
      decoding = false;
      originalCanvas.width = image.width;
      originalCanvas.height = image.height;
      originalCanvas.style.width = `${image.width}px`;
      context.putImageData(new ImageData(image.rgba, image.width, image.height), 0, 0);
      await convert();
    } catch (cause) {
      if (ticket !== revision || (cause instanceof Error && cause.name === 'AbortError')) return;
      const message = cause instanceof Error ? cause.message : 'This image could not be opened. Choose another picture.';
      busy = false;
      decoding = false;
      status = '';
      error = message;
      if (source) convert(true);
    }
  }

  async function convert(preserveError = false): Promise<void> {
    if (!source || decoding) return;
    const image = source;
    const ticket = ++revision;
    worker?.terminate();
    busy = true;
    if (!preserveError) error = '';
    status = 'Rendering artwork…';
    try {
      const { masks } = await buildFontMasks(characterSize, FONT_FAMILY, options());
      if (ticket !== revision) return;
      const {width,height}=layout.working;
      const layer = adjustedCanvas;
      if (!layer) throw new Error('The preview is not ready.');
      layer.width = width;
      layer.height = height;
      const context = layer.getContext('2d');
      if (!context) throw new Error('Cannot prepare the adjusted image.');
      let samples=image.rgba;
      if(originalCanvas && (width!==image.width || height!==image.height)){
        resize(context,originalCanvas,layout.working,cover);
        samples=context.getImageData(0,0,width,height).data;
      }
      const adjusted=adjustPhoto(grading(samples,width,settings,curves),width,settings);
      const inkPixels=offsetPixels(adjusted,width,settings.offsetX,settings.offsetY);
      const rgba=inkPixels.slice();
      context.putImageData(new ImageData(adjusted,width,height),0,0);
      // Resample the framed source for text independently. Keeping the art
      // raster separate avoids distorting PNG, SVG and colour exports.
      let compensated:Uint8ClampedArray|undefined;
      const textHeight=rowsForText*cellSize.height;
      const textWidth=layout.counts.width*cellSize.width;
      if(autoRows && originalCanvas && (textHeight!==height || textWidth!==width)){
        const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
        if(!ctx)throw new Error('Cannot prepare the text preview.');
        ctx.canvas.width=textWidth;
        ctx.canvas.height=textHeight;
        ctx.imageSmoothingQuality='high';
        const box=centred(originalCanvas,frame,cover);
        ctx.scale(textWidth/frame.width,textHeight/frame.height);
        ctx.drawImage(originalCanvas,box.x,box.y,box.width,box.height);
        const raw=ctx.getImageData(0,0,textWidth,textHeight).data;
        const graded=adjustPhoto(grading(raw,textWidth,settings,curves),textWidth,settings);
        compensated=offsetPixels(graded,textWidth,settings.offsetX,settings.offsetY);
      }
      worker = new Worker(new URL('./workers/render.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (ticket !== revision) return;
        const response = event.data;
        if (!isRenderResponse(response)) {
          error = 'The renderer returned an invalid response. Try opening the picture again.';
          busy = false;
          status = '';
          worker?.terminate();
          worker = undefined;
          return;
        }
        if (response.id !== revision) return;
        if (response.type === 'result') {
          tones=colourCells(response.result,adjusted,studio,settings.levels,lightInk);
          textPixels=inkPixels;
          textResult=response.textResult;
          plainPixels=compensated??inkPixels;
          result = response.result;
          completedRevision = ticket;
          busy = false;
          status = '';
        } else {
          error = response.message || 'Rendering failed. Try a larger character size.';
          busy = false;
          status = '';
        }
        worker?.terminate();
        worker = undefined;
      };
      worker.onerror = () => {
        if (ticket !== revision) return;
        error = 'Rendering could not finish. Try opening the picture again.';
        busy = false;
        status = '';
        worker?.terminate();
        worker = undefined;
      };
      // On small grids detect edges before resampling into text cells. Keep
      // the original artwork path and its calibrated font masks unchanged.
      const longest=Math.max(width,height);
      const factor=Math.min(4,Math.round(Math.min(420,Math.max(image.width,image.height))/longest));
      let detailPixels:Uint8ClampedArray|undefined;
      if(factor>1 && originalCanvas && inkMode!=='original'){
        const w=width*factor,h=height*factor;
        const detail=document.createElement('canvas').getContext('2d');
        if(detail){
          resize(detail,originalCanvas,{width:w,height:h},cover);
          const pixels=detail.getImageData(0,0,w,h).data;
          const graded=adjustPhoto(grading(pixels,w,settings,curves),w,settings);
          detailPixels=offsetPixels(graded,w,settings.offsetX*factor,settings.offsetY*factor);
        }
      }
      const request: RenderRequest = { id: ticket, type: 'render', input: {
        rgba, width, height, characterSize, includeSamples:true, detailPixels, inkMode:inkMode==='original'?undefined:inkMode,
        shadeLevels: shades, colorStrength, dither: settings.dither, gapX: settings.gapX, gapY: settings.gapY,
        tuning:{algorithm:studio.algorithm,density:settings.density,minimum:settings.minimum,maximum:settings.maximum,adaptive:settings.adaptive},
        theme: lightInk?'dark':'light', masks,
      } };
      if(compensated)request.textInput={...request.input,rgba:compensated,width:textWidth,height:textHeight,detailPixels:undefined};
      worker.postMessage(request, detailPixels ? [rgba.buffer,detailPixels.buffer] : [rgba.buffer]);
    } catch (cause) {
      if (ticket !== revision) return;
      error = cause instanceof Error ? cause.message : 'Rendering failed. Try opening the picture again.';
      busy = false;
      status = '';
    }
  }

  let textPaper=$state<'Auto'|'Light'|'Dark'>('Auto');
  const textDark=$derived(textPaper==='Auto' ? dark : textPaper==='Dark');
  let joinRows=$state(true);
  let regularTexture=$state<'Smooth'|'Brick'>('Smooth');
  let universalTexture=$state<'Engraving'|'Smooth'|'Brick'>('Engraving');
  let textMode=$state<TextMode>('ASCII');
  let textStyle=$state<TextStyle>('Balanced');

  const matched=$derived(studio.alphabet==='Braille' && (textMode==='ASCII'||textMode==='Extended Unicode'||textMode==='Hybrid'));
  let universal=$state(false);
  const canUniversal=$derived(matched && inkMode==='auto' && view!=='colour');
  const useUniversal=$derived(canUniversal && universal);
  const textGlyphs=$derived(matched ? calibrate(textFont,textMode) : []);
  const canTexture=$derived(view==='text' && matched && textMode!=='ASCII' && textGlyphs.some(g=>g.char==='║'));
  const selectedTexture=$derived(useUniversal?universalTexture:regularTexture);
  const texture=$derived(selectedTexture==='Brick' && !canTexture?'Smooth':selectedTexture);
  const canJoin=$derived(canTexture && texture!=='Brick' && supportsJoining(textFont));
  const wideGaps=$derived(github && canJoin && supportsJoining(textFont,true));
  const currentText=$derived(view==='colour' || !autoRows ? result : textResult??result);
  const plainText=$derived.by(()=>{
    if(view==='adaptive')return readyDrawing?.text??'';
    const art=currentText;
    if(!art || revision!==completedRevision)return '';
    const alternate=useUniversal ? undefined : view==='colour'
      ? (darkPaper(inkPaper,inkDepth) ? art.darkText : undefined)
      : (art.reverseText?.darkPaper===textDark ? art.reverseText : undefined);
    if(!matched){
      const grid=alternate ? {...art,cells:art.cells.map((cell,i)=>({...cell,glyph:alternate.glyphs[i]}))} : art;
      return characterGrid(grid,symbols(studio),textMode==='Blocks');
    }
    const grid=alternate ? {...art,samples:alternate.samples} : art;
    const detail=view==='text' && texture!=='Brick' && textMode==='Hybrid' && inkMode==='auto' && grid.columns<108;
    const input=useUniversal && plainPixels ? universalText(grid,plainPixels,texture==='Engraving') : detail && plainPixels ? refineText(grid,plainPixels,textDark) : grid;
    const hybrid=textMode==='Hybrid' && (useUniversal?'universal':true);
    const text=matchText(input,textGlyphs,textStyle,hybrid,view==='colour' && !!alternate);
    if(canJoin && joinRows)return smoothText(text,detail,wideGaps);
    return canTexture && texture==='Brick' ? continuousText(text,textGlyphs) : text;
  });
  let textPixels=$state.raw<Uint8ClampedArray>();
  let inkSettings=$state({...initialInk});
  let inkDepth=$state<Depth>('Truecolor');
  let inkPaper=$state('#fffefa');
  const sampled=$derived(view==='colour' && result && textPixels && plainText
    ? sampleInk(result,plainText,textPixels,masksForText(textFont,result.cellWidth,result.cellHeight)) : null);
  const coloured=$derived(sampled && result
    ? colourGrid(sampled,result.columns,inkPaper,inkSettings,inkDepth,textFont,result.cellHeight/result.cellWidth) : null);
  let inkURL=$state('');
  $effect(()=>{
    if(!coloured){inkURL='';return;}
    const url=URL.createObjectURL(new Blob([inkSVG(coloured)],{type:'image/svg+xml'}));
    inkURL=url;
    return ()=>URL.revokeObjectURL(url);
  });
  function textChanged(){
    manualRevision=-1;
    status='';
  }
  const textLength = $derived(Array.from(plainText).length);
  const byteCount = $derived(new TextEncoder().encode(plainText).byteLength);
  const number = new Intl.NumberFormat('en');
  let manualCopy = $state<HTMLTextAreaElement>();
  let manualRevision = $state(-1);

  async function copyText() {
    if (!result || !canDownload) return;
    const ticket = revision;
    const text = plainText;
    try {
      await navigator.clipboard.writeText(text);
      if (ticket !== revision || text!==plainText) return;
      manualRevision = -1;
      status = 'Text copied.';
    } catch {
      if (ticket !== revision || text!==plainText) return;
      manualRevision = ticket;
      status = 'Use Copy on the selected text below.';
      await tick();
      if (manualCopy && ticket === revision) {
        manualCopy.value = text;
        manualCopy.focus();
        manualCopy.select();
      }
    }
  }

  async function download(): Promise<void> {
    if (!canDownload || !result || !canvas) return;
    if(view==='adaptive'){
      downloadBlob(new Blob([plainText],{type:'text/plain;charset=utf-8'}),'fleckwork.txt');
      return;
    }
    const image = result;
    exporting = true;
    error = '';
    try {
      const opts = options();
      const ticket = revision;
      const selected = format;
      const resolution = drawn;
      const blob = raster ? await encodePNG(canvas) : format === 'svg' ? exportSVG(image, {...opts,dimensions:output,cover}) : new Blob([plainText],{type:'text/plain;charset=utf-8'});
      if (ticket !== revision || selected !== format || resolution !== drawn) return;
      const extension = format === 'text' ? 'txt' : format === 'avatar' ? 'png' : format;
      downloadBlob(blob, `braille-art.${extension}`);
      status = 'Download prepared.';
    } catch {
      error = 'The download could not be prepared. Try again or choose another format.';
    } finally {
      exporting = false;
    }
  }

  function drop(event: DragEvent): void {
    resetDrag();
    if (!hasFiles(event)) return;
    event.preventDefault();
    const files = event.dataTransfer?.files;
    if (files?.length !== 1) {
      error = 'Choose one picture at a time.';
      return;
    }
    openFile(files[0]);
  }

  // MDN DataTransfer.files: file contents are available only on drop/paste.
  function hasFiles(event: DragEvent): boolean {
    return event.dataTransfer?.types.includes('Files') ?? false;
  }

  function resetDrag(): void {
    dragDepth = 0;
    dragging = false;
  }

  function dragEnter(event: DragEvent): void {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth++;
    dragging = true;
  }

  function dragOver(event: DragEvent): void {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }

  function dragLeave(): void {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) resetDrag();
  }

  function guardFileDrag(event: DragEvent): void {
    if (event.defaultPrevented || !hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
  }

  function guardFileDrop(event: DragEvent): void {
    resetDrag();
    if (hasFiles(event)) event.preventDefault();
  }

  function paste(event: ClipboardEvent): void {
    if (event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof Element) {
      const editable = target.closest('textarea, [contenteditable]');
      if (editable instanceof HTMLTextAreaElement || (editable instanceof HTMLElement && editable.isContentEditable)) return;
      const input = target.closest('input');
      if (input instanceof HTMLInputElement && !['range', 'radio', 'checkbox', 'button', 'submit', 'reset', 'file', 'image', 'color', 'hidden'].includes(input.type)) return;
    }
    // Native paste uses the event's files; no clipboard permission or HTML/URL reads.
    const images = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith('image/'));
    if (images.length === 0) return;
    event.preventDefault();
    if (images.length !== 1) {
      error = 'Choose one picture at a time.';
      return;
    }
    const image = images[0];
    if (!image) return;
    // ASVS 2.2.1 / 5.2.1 / 5.2.2 / 5.2.6: every path reuses decoding validation.
    void openFile(image.name ? image : new File([image], 'image.png', { type: image.type }));
  }

  function changeShades(value: string): void {
    const next = value === 'continuous' ? 'continuous' : Number(value);
    if (isShadeLevels(next)) {
      shades = next;
      void convert();
    }
  }

  function changeFormat(value: string): void {
    if (value !== 'avatar' && value !== 'png' && value !== 'svg' && value !== 'text') return;

    format = value;
    void convert();
  }

  function changeBackground(value: string): void {
    if (value === 'transparent' || value === 'dark' || value === 'light') {
      background = value;
      void convert();
    }
  }
</script>

<svelte:document onfullscreenchange={()=>{full=document.fullscreenElement===previewPanel;}} />
<svelte:window onpaste={paste} ondragover={guardFileDrag} ondrop={guardFileDrop} ondragend={resetDrag} onblur={resetDrag} onkeydown={(event) => { if (event.key === 'Escape') { resetDrag(); if(full) void toggleFull(); } }} ondragleave={(event) => { if (event.relatedTarget === null && (event.target === document.documentElement || event.target === document.body || event.target === document)) resetDrag(); }} />

<svelte:head><meta name="description" content="Turn pictures into character art. Images are processed in your browser." /></svelte:head>

<div class="app-shell">
  <header class="app-header" inert={full}>
    <div>
      <h1>Fleckwork</h1>
      <p>Turn pictures into character art.</p>
    </div>
    <button class="button" onclick={() => picker?.click()}>Open image</button>
    <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={picker} aria-label="Open a PNG, JPEG or WebP image" onchange={(event) => { openFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
  </header>

  <main class="workspace">
    <section bind:this={previewPanel} class:full class:phone class={['preview-panel', { 'is-file-drag': dragging }]} aria-label="Image preview" aria-busy={busy}>
      <div class="preview-toolbar">
        <span class="file-label">{filename || 'Preview'}</span>
        {#if hasImage}
          <div class="screen-controls">
            <button aria-pressed={phone} onclick={()=>phone=!phone} title="Preview at 390 × 844 pixels">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="1.5" width="10" height="17" rx="2"/><path d="M8 16h4"/></svg>
              Phone
            </button>
            <button onclick={toggleFull}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d={full?'M7 2v5H2m11-5v5h5M7 18v-5H2m11 5v-5h5':'M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5'}/></svg>
              {full?'Exit full screen':'Full screen'}
            </button>
          </div>
        {/if}
        <fieldset class="view-picker" disabled={!hasImage}>
          <legend class="visually-hidden">Preview mode</legend>
          <label><input type="radio" name="view" value="braille" bind:group={view} />Art</label>
          <label><input type="radio" name="view" value="adaptive" bind:group={view} onchange={textChanged}/>Adaptive</label>
          <label><input type="radio" name="view" value="text" bind:group={view}
            onchange={()=>{if(lineHeight && format!=='text')queueMicrotask(()=>void convert());}} />Plain text</label>
          <label><input type="radio" name="view" value="colour" bind:group={view} />Colour text</label>
          <label><input type="radio" name="view" value="compare" bind:group={view} />Compare</label>
          <label><input type="radio" name="view" value="adjusted" bind:group={view} />Adjusted</label>
          <label><input type="radio" name="view" value="original" bind:group={view} />Original</label>
        </fieldset>
      </div>
      <div bind:contentRect={stageRect} class="preview-stage" class:dark-text-paper={textDark} role="region" aria-label="Picture drop area" ondragenter={dragEnter} ondragover={dragOver} ondragleave={dragLeave} ondrop={drop}>
        {#if dragging}<div class="drop-hint" aria-hidden="true"><span>{hasImage ? 'Drop to replace image' : 'Drop image here'}</span></div>{/if}
        <div class="screen-surface" style:zoom={phone ? phoneZoom : 1}>
        {#if !hasImage}
          <div class="empty-state">
            <div class="braille-mark" aria-hidden="true">⠿⠄⢀⣾</div>
            <h2>Open a picture to begin</h2>
            <p>Drop it here, or paste from your clipboard.</p>
            <p class="file-limits">PNG, JPEG or WebP · up to 10 MB and 40 megapixels</p>
          </div>
        {/if}
        {#if hasImage && view==='colour'}
          {#if coloured && inkURL}
            <img class="ink-preview" src={inkURL} alt="Colour character art preview"/>
          {:else if busy}
            <p class="preparing">Preparing colour text…</p>
          {/if}
        {/if}
        {#if hasImage && view==='adaptive'}
          {#if plainText}
            <pre class="text-preview adaptive-text" aria-label="Adaptive character drawing">{plainText}</pre>
          {:else}
            <p class="preparing" role="status">{readyDrawing?.note || (useDepth || useVision ? 'Preparing local vision models and drawing…' : 'Drawing…')}</p>
          {/if}
        {/if}
        {#if hasImage && view === 'text'}
          {#if plainText}
            <pre class="text-preview" style:font-family={fontStack(textFont)} style:font-size={textSize+'px'} style:line-height={lineHeight?rowHeight+'px':undefined} aria-label="Plain text preview">{plainText}</pre>
          {:else if busy}
            <p class="preparing">Preparing text…</p>
          {/if}
        {/if}
        <canvas bind:this={canvas} hidden={!hasImage || view !== 'braille' || !result} aria-label="Rendered artwork">Your picture rendered as Braille character art.</canvas>
        <canvas bind:this={comparison} hidden={!hasImage || view !== 'compare'} aria-label="Original and art comparison"></canvas>
        <canvas bind:this={adjustedCanvas} hidden={!hasImage || view !== 'adjusted'} aria-label="Adjusted photo"></canvas>
        <canvas bind:this={originalCanvas} hidden={!hasImage || view !== 'original'} aria-label="Original image">Your original picture.</canvas>
        {#if hasImage && !result && view === 'braille'}<p class="preparing">Preparing your first preview…</p>{/if}
        </div>
      </div>
      {#if view==='compare' && hasImage}
        <label class="split">Original<input aria-label="Comparison position" type="range" bind:value={compare} />Art</label>
      {/if}
      <section class="preview-footer" aria-label="Plain text requirements">
        {#if view==='adaptive' && hasImage}
          <div class="text-heading">
            <h2>Adaptive drawing · {drawingColumns} × {drawingRows}</h2>
            <button class="button" disabled={!canDownload} onclick={copyText}>Copy text</button>
          </div>
          {#if readyDrawing?.note}<p role="status">{readyDrawing.note}</p>{/if}
          {#if plainText}
            <p>{number.format(textLength)} characters · {number.format(byteCount)} bytes · Paste in a monospace block with wrapping off. {asciiOnly?'':'Use JuliaMono for the full character set.'}</p>
          {/if}
        {:else if currentText && plainText}
          <div class="text-heading">
            <h2>{view==='colour'?'Colour text':'Plain text'} · {studio.alphabet === 'Braille' ? textMode : studio.alphabet}</h2>
            <button class="button" disabled={!canDownload} onclick={copyText}
              title="Copy the full character grid without colour or styling">Copy text</button>
          </div>
          <div class="text-options">
            {#if view==='text'}
              <label>{useUniversal?'Preview background':'Paste background'}
                <select id="text-paper" bind:value={textPaper} onchange={textChanged}>
                  <option value="Auto">Auto · {dark?'Dark':'Light'}</option>
                  <option>Light</option>
                  <option>Dark</option>
                </select>
              </label>
            {/if}
            {#if studio.alphabet==='Braille'}
              <label>Text characters
                <select id="text-mode" bind:value={textMode} onchange={textChanged}>
                  {#each textModes as mode}<option value={mode}>{mode==='ASCII'?'ASCII · compatible':mode}</option>{/each}
                </select>
              </label>
              {#if matched}
                <label>Style
                  <select id="text-style" bind:value={textStyle} onchange={textChanged}>
                    {#each styles as style}<option>{style}</option>{/each}
                  </select>
                </label>
              {/if}
            {/if}
            {#if view==='text' && (useUniversal || canTexture)}
              <label>Texture
                <select id="text-texture" value={texture} onchange={(event)=>{
                  const value=event.currentTarget.value;
                  if(value==='Engraving')universalTexture=value;
                  else if(value==='Smooth' || value==='Brick'){
                    if(useUniversal)universalTexture=value;
                    else regularTexture=value;
                  }
                  textChanged();
                }}>
                  {#if useUniversal}<option>Engraving</option>{/if}
                  <option>Smooth</option>
                  {#if canTexture}<option>Brick</option>{/if}
                </select>
              </label>
            {/if}
            <label>Preview font
              <select id="text-font" bind:value={textFont} onchange={()=>{
                textChanged();
                if(destination==='pixels'||autoRows)queueMicrotask(()=>void convert());
              }}>
                {#each fonts as font}<option value={font}>{font==='monospace'?'System mono':font}</option>{/each}
              </select>
            </label>
          </div>
          {#if view==='text' && canUniversal}
            <label><input type="checkbox" id="universal" bind:checked={universal} onchange={textChanged}/> Universal</label>
            {#if universal}<p>Changing the preview background keeps the same text.</p>{/if}
          {/if}
          {#if canJoin}
            <label><input type="checkbox" id="join-rows" bind:checked={joinRows} onchange={textChanged}/> Reduce row gaps</label>
            <p>Uses extra Unicode marks. Turn off if the pasted text shows boxes or shifts out of alignment.</p>
          {/if}
          {#if view==='text' && !useUniversal}
            <p>{inkMode==='auto' ? 'Auto follows your system theme. Choose the background where you’ll paste.' : 'Manual character placement overrides automatic shading. Select Auto contrast to adapt to the background.'}</p>
          {/if}
          {#if matched && textMode==='Hybrid' && !textGlyphs.some(g=>g.char.charCodeAt(0)>=0x2800)}
            <p>Braille dots skipped because this font lacks matching single-width glyphs.</p>
          {/if}
          {#if matched && textMode!=='ASCII'}
            <p>Missing symbols after pasting? Switch to ASCII for wider support.</p>
          {/if}
          {#if coloured}
            <InkControls bind:settings={inkSettings} bind:depth={inkDepth} bind:paper={inkPaper}
              art={coloured} text={plainText} disabled={!canDownload}/>
          {/if}
          <dl class="text-stats">
            <div><dt>Grid</dt><dd>{currentText.columns} × {currentText.rows}</dd></div>
            <div><dt>Characters</dt><dd>{number.format(textLength)}</dd></div>
            <div><dt>UTF-8 size</dt><dd>{number.format(byteCount)} bytes</dd></div>
          </dl>
          <p class="destination-status" aria-live="polite">
            {#if destination==='none'}
              Needs {currentText.columns} columns. Set Destination width to fit a smaller space.
            {:else if capacity===0}
              Too narrow for one character. Allow at least {Math.ceil(advance)} px.
            {:else}
              {fitted ? 'Fitted from '+baseLayout.counts.width+' × '+baseLayout.counts.height+' · ' : ''}
              {currentText.columns} of {capacity} columns{destination==='pixels' ? ' · ~'+Math.ceil(currentText.columns*advance)+' of '+pixelWidth+' px' : ''}
            {/if}
          </p>
          <p>Includes spaces and {currentText.rows-1} line {currentText.rows===2?'break':'breaks'}. Use a monospace code block with wrapping off.
            {#if studio.alphabet==='Custom'}Wide symbols may affect alignment.{/if}
          </p>
        {/if}
        <span role="status" aria-live="polite">{status || (!hasImage ? 'Images stay in your browser.' : '')}</span>
      </section>
      {#if manualRevision === revision}
        <textarea class="manual-copy" bind:this={manualCopy} aria-label="Character art to copy" readonly value={plainText} wrap="off" rows="8"></textarea>
      {/if}
      <details hidden={!result || view==='adaptive'} class="miniatures"><summary>Avatar previews</summary>
      <div class="thumbs">
        {#each sizes as size,i}
          <button class:expanded={size===460 && large} onclick={()=>{large=!large}} disabled={size!==460}
            aria-label={size===460?'Toggle 460 pixel preview':size+' pixel preview'}>
            <canvas bind:this={thumbs[i]} width={size} height={size}></canvas>{size} px{size===460?' ↗':''}
          </button>
        {/each}
      </div>
      </details>
    </section>

    <aside inert={full} class="controls" aria-label="Image controls">
      <section class="control-section">
        <fieldset class="image-controls" disabled={!hasImage || decoding}>
        {#if view==='adaptive'}
          <div class="adaptive-controls">
            <label class="field">Columns<input id="drawing-width" type="number" min="1" max="256" bind:value={columns} onchange={()=>{columns=drawingColumns;textChanged();}}/></label>
            <label class="field">Rows<input id="drawing-rows" type="number" min="1" max="256" value={drawingRows} onchange={e=>{
              rowsOverride=Math.max(1,Math.min(256,Math.round(e.currentTarget.valueAsNumber)||drawingRows));
              e.currentTarget.value=String(rowsOverride);
            }}/></label>
            <label><input type="checkbox" checked={!rowsOverride} onchange={e=>rowsOverride=e.currentTarget.checked?0:drawingRows}/> Automatic rows</label>
            <label class="field">Characters<select id="drawing-set" bind:value={asciiOnly} onchange={textChanged}>
              <option value={false}>JuliaMono · Unicode</option><option value={true}>ASCII only</option>
            </select></label>
            <label class="field">Paste background<select bind:value={textPaper} onchange={textChanged}>
              <option value="Auto">Auto</option><option>Light</option><option>Dark</option>
            </select></label>
          </div>
          <details>
            <summary>Optional vision models</summary>
            <p>First use downloads the selected files and an 11 MB runtime. Images stay on this device. Large models can be slow on phones.</p>
            <label><input id="depth" type="checkbox" bind:checked={useDepth}/> Depth Anything V2 Small · 26 MB · enhance depth edges</label>
            <label><input id="vision" type="checkbox" bind:checked={useVision}/> CLIP · 85 MB · choose between three drawings</label>
          </details>
        {:else if format === 'avatar'}
          <label class="field">Square size (px)
            <input id="avatar-size" type="number" min="1" max="4096" value={avatarSize} onchange={event=>{
              avatarSize=Math.max(1,Math.min(4096,Math.round(event.currentTarget.valueAsNumber)||avatarSize));
              event.currentTarget.value=String(avatarSize);
              grid=automatic();
              void convert();
            }}/>
          </label>
        {:else if format !== 'text' && source}
          <Dimensions label="Image size" choice={pixels} current={output} limit={pixelLimit} change={changePixels}/>
        {/if}
          <fieldset class="framing">
            <legend>Framing</legend>
            {#each ['fit','fill'] as mode}
              <label>
                <input type="radio" name="framing" value={mode} bind:group={framing} onchange={()=>queueMicrotask(()=>void convert())}/>
                {mode==='fit'?'Fit':'Fill'}
              </label>
            {/each}
          </fieldset>
          <p class="format-note">{cover?'Crop the edges to fill the frame.':'Keep the whole photo in the frame.'}</p>
          {#if view!=='adaptive'}
          <Dimensions label={autoRows?'Base character grid':'Character grid'} grid choice={grid} current={layout.counts} limit={layout.limit}
            change={value=>{
              if(!value.linked && (grid.linked || value.axis==='height'))lineHeight=0;
              if(value.linked && (!grid.linked || !value.width))lineHeight=lineHeight||defaultLineHeight;
              grid=value;
              void convert();
            }}/>
          <div class="destination">
            {#if view==='text' || format==='text'}
              <label class="field row-height">Paste destination
                <select id="paste-target" bind:value={pasteTarget} onchange={()=>{
                  lineHeight=lineHeight||defaultLineHeight;
                  queueMicrotask(()=>void convert());
                }}>
                  <option value="standard">{destination==='pixels'?'Browser':'Terminal'}</option>
                  <option value="github">GitHub README</option>
                </select>
              </label>
              <label class="field row-height">Plain text line height
                <select id="line-height" bind:value={lineHeight} onchange={()=>queueMicrotask(()=>void convert())}>
                  <option value={0}>Use grid rows</option>
                  {#if pasteTarget==='github'}
                    <option value={lineHeight||defaultLineHeight}>Automatic · 1.45×</option>
                  {:else}
                  {#each [1,1.1,1.2,1.3,1.4,1.5,1.6] as factor}
                    <option value={factor}>{factor.toFixed(1)}×</option>
                  {/each}
                  {/if}
                </select>
              </label>
              {#if lineHeight}
                <p aria-live="polite">Auto rows · {layout.counts.width} × {rowsForText} at {Number(rowHeight.toFixed(2))} px per row</p>
                <p class="row-note">{#if github}Use a fenced code block on GitHub. Preview assumes 13.6 px text.{:else}Match the {destination==='pixels'?'browser':'terminal'} line height where you’ll paste.{/if} TXT files only carry characters.</p>
              {/if}
            {/if}
            <label for="destination-unit">Destination width</label>
            <div class="destination-fields">
              <select id="destination-unit" bind:value={destination} onchange={()=>queueMicrotask(()=>void convert())}>
                <option value="none">No limit</option>
                <option value="columns">Columns</option>
                <option value="pixels">Pixels</option>
              </select>
              {#if destination!=='none'}
                <input type="number" id="destination-width" aria-label={destination==='columns'?'Available columns':'Available pixels'}
                  value={destination==='columns'?columnLimit:pixelWidth} min="1" max={destination==='columns'?1024:16384}
                  onchange={e=>setDestination(e.currentTarget)} onkeydown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
              {/if}
            </div>
            {#if destination==='pixels' && !github}
              <label class="destination-fields">Font size (px)
                <input type="number" id="destination-font-size" value={fontSize} min="6" max="96" step="0.1"
                  onchange={e=>setDestination(e.currentTarget)} onkeydown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
              </label>
              <p>Enter usable width without padding. Estimate uses the preview font at {fontSize} px.</p>
            {/if}
            {#if destination!=='none'}
              <p aria-live="polite">{capacity===0 ? 'Too narrow. Use at least '+Math.ceil(advance)+' px.' :
                (fitted ? 'Auto-fit · ' : 'Fits · ')+layout.counts.width+' × '+(view==='text'?rowsForText:layout.counts.height)+' · '+capacity+' columns available'}</p>
            {/if}
          </div>
                  <label class="field">Ink palette
                    <select id="palette" bind:value={studio.palette} onchange={()=>queueMicrotask(()=>void convert())}>
                      {#each choices.palette as item}<option>{item}</option>{/each}
                    </select>
                  </label>
                  <label class="field">Character set
                    <select id="alphabet" bind:value={studio.alphabet} onchange={()=>queueMicrotask(()=>void convert())}>
                      {#each choices.alphabet as item}<option>{item}</option>{/each}
                    </select>
                  </label>
                  {#if studio.alphabet==='Custom'}
                    <label class="field">Symbols from sparse to dense
                      <input maxlength="64" id="symbols" value={studio.symbols} oninput={e=>{studio.symbols=e.currentTarget.value;void convert()}}/>
                    </label>
                  {/if}
          {/if}
        </fieldset>
        <details>
        <summary>More options</summary>
        <div class="editor-tabs" role="tablist" aria-label="Editing tools">
          {#each tabs as name}
            <button role="tab" id={'tab-'+name} aria-controls={'panel-'+name} aria-selected={tab === name}
              tabindex={tab === name ? 0 : -1} onclick={() => tab = name} onkeydown={navigateTabs}>{name}</button>
          {/each}
        </div>
        {#each tabs as name}
          <div role="tabpanel" id={'panel-'+name} aria-labelledby={'tab-'+name} hidden={tab !== name}>
              <div class="control-title">
                <h2>{name}</h2>
                <button disabled={!hasImage || decoding} onclick={resetTab} aria-label={'Reset '+name}>Reset</button>
              </div>
              <fieldset class="image-controls" disabled={!hasImage || decoding}>
                {#if name === 'Characters'}
                  <label class="field">Automatic grid
                    <select id="density-mode" value={densityMode} onchange={event=>{
                      densityMode=event.currentTarget.value==='pixel'?'pixel':'visual';
                      grid=automatic();
                      void convert();
                    }}>
                      <option value="visual">Fixed visual density</option>
                      <option value="pixel">Fixed character size</option>
                    </select>
                  </label>
                  {#if raster && studio.alphabet==='Braille'}
                    <label class="field">Dot shape
                      <select id="shape" bind:value={studio.shape} onchange={()=>queueMicrotask(()=>void convert())}>
                        {#each choices.shape as item}<option>{item}</option>{/each}
                      </select>
                    </label>
                    {#if studio.shape==='Font'}<p class="format-note">Choose a geometric shape for adjustable dot size.</p>{/if}
                  {/if}
                  <label class="field" for="character-size"><span>Character size <output for="character-size">{characterSize} px</output></span><input id="character-size" type="range" min="4" max="12" step="1" value={characterSize} oninput={(event) => { characterSize = event.currentTarget.valueAsNumber; convert(); }} /></label>
                  {#if studio.palette==='Original'}
                  <label class="field" for="colour-strength" ><span>Colour strength <output for="colour-strength">{colorStrength}%</output></span><input id="colour-strength" type="range" min="0" max="100" step="1" value={colorStrength} oninput={(event) => { colorStrength = event.currentTarget.valueAsNumber; convert(); }} /></label>
                  {/if}
                {/if}
                {#if name==='Rendering'}
                  <label class="field">Character placement
                    <select id="ink-mode" bind:value={inkMode} onchange={()=>queueMicrotask(()=>void convert())}>
                      <option value="auto">Auto contrast</option>
                      <option value="shadows">Dark areas</option>
                      <option value="highlights">Light areas</option>
                      <option value="original">Original density</option>
                    </select>
                  </label>
                  <label class="field">Dithering
                    <select id="algorithm" bind:value={studio.algorithm} onchange={()=>queueMicrotask(()=>void convert())}>
                      {#each choices.algorithm as item}<option>{item}</option>{/each}
                    </select>
                  </label>
                {:else if name==='Background'}
                  <label class="link-spacing"><input type="checkbox" bind:checked={studio.customPaper} onchange={()=>queueMicrotask(()=>void convert())}/>Custom background colour</label>
                  {#if studio.customPaper}
                    <label class="field">Background colour<input type="color" id="paper" bind:value={studio.paper} oninput={()=>queueMicrotask(()=>void convert())}/></label>
                  {/if}
                  {#if raster}
                    <label class="field">Blend mode
                      <select id="blend" bind:value={studio.blend} onchange={()=>queueMicrotask(()=>void convert())}>
                        {#each choices.blend as item}<option>{item}</option>{/each}
                      </select>
                    </label>
                  {/if}
                  {#if studio.palette!=='Original' && !monochrome}
                    <div class="swatches">
                      <label>Shadows <input type="color" id="low" bind:value={studio.low} oninput={()=>queueMicrotask(()=>void convert())}/></label>
                      <label>Highlights <input type="color" id="high" bind:value={studio.high} oninput={()=>queueMicrotask(()=>void convert())}/></label>
                    </div>
                  {/if}
                {/if}
                {#each sliders as [key, label, min, max] (key)}
                  {#if visible(key,name)}
                    {@const value=key==='weight'?dotWeight:settings[key]}
                    {@const spacing = ['gapX','gapY','offsetX','offsetY'].includes(key)}
                    {#if key === 'gapX'}
                      <label class="link-spacing"><input type="checkbox" checked={linked} onchange={(event) => {
                        linked = event.currentTarget.checked;
                        if (linked) adjust('gapX', settings.gapX);
                      }} />Link horizontal and vertical spacing</label>
                    {/if}
                    <label class="field" for={key}>
                      <span>{label} <output for={key}>{key==='exposure' ? value/10 : value}{spacing ? ' px' : key==='levels'?'':key==='exposure'?' EV':'%'}</output></span>
                      <input id={key} type="range" {min} {max} value={value}
                        oninput={(event) => adjust(key, event.currentTarget.valueAsNumber)} />
                    </label>
                  {/if}
                {/each}
                {#if name === 'Rendering'}
                  <label class="field" for="shade-levels" ><span>Shade levels</span><select id="shade-levels" value={shades} onchange={(event) => changeShades(event.currentTarget.value)}>{#each SHADE_LEVELS as level (level)}<option value={level}>{level === 'continuous' ? 'Continuous' : level}</option>{/each}</select></label>
                {:else if name==='Image'}
                  <h2>Tone curves</h2>
                  <select aria-label="Curve channel" bind:value={channel}>
                    {#each channels as item,index}<option value={index}>{item}</option>{/each}
                  </select>
                  <svg class="curve" viewBox="0 0 100 100" aria-label="Tone curve" role="img">
                    <path d="M0 100L100 0M0 50H100M50 0V100" fill="none" stroke="var(--border)"/>
                    <polyline points={curves[channel].map((v,i)=>i*25+','+(100-v)).join(' ')} fill="none" stroke="currentColor" />
                    {#each curves[channel] as v,i}<circle cx={i*25} cy={100-v} r="2" fill="currentColor"/>{/each}
                  </svg>
                  {#each curves[channel] as v,i}
                    <label class="field"><span>{i*25}% input <output>{v}%</output></span>
                      <input type="range" id={'curve-'+i} value={v} oninput={event=>{curves[channel][i]=event.currentTarget.valueAsNumber;void convert()}}/>
                    </label>
                  {/each}
                  <p class="format-note">Choose Adjusted above the preview to see the photo before conversion.</p>
                {/if}
              </fieldset>
          </div>
        {/each}
        </details>
      </section>

      <section class="control-section export-section" aria-label="Download options">
        {#if view==='adaptive'}
          <button class="button primary download" onclick={download} disabled={!canDownload}>Download TXT</button>
        {:else}
        <div class="control-title">
          <h2>{view==='colour'?'Export original art':'Export'}</h2>
          {#if source && format !== 'text'}
            <span class="export-size">{format === 'avatar' ? avatarSize : output.width} × {format === 'avatar' ? avatarSize : output.height} px</span>
          {/if}
        </div>
        {#if format !== 'avatar' && format !== 'text' && !studio.customPaper}
          <label class="field" for="export-background"><span>Background</span><select id="export-background" value={background} onchange={(event) => changeBackground(event.currentTarget.value)} disabled={!hasImage || decoding}><option value="transparent">Transparent</option><option value="dark">Dark</option><option value="light">Light</option></select></label>
        {/if}
        <label class="field" for="export-format"><span>Format</span><select id="export-format" value={format} onchange={(event) => changeFormat(event.currentTarget.value)}><option value="png">PNG image</option><option value="avatar">Avatar PNG</option><option value="svg">SVG text</option><option value="text">Plain text</option></select></label>
        <p class="format-note">
          {#if format === 'text'}Text keeps the characters without colour or styling.
          {:else if format === 'svg'}Editable text uses the viewer’s font. Blend and geometric dot effects are PNG only.
          {:else}
            {format === 'avatar' ? 'Opaque square image.' : 'PNG matches the preview.'}
          {/if}
        </p>
        <button class="button primary download" onclick={download} disabled={!canDownload}>{exporting ? 'Preparing…' : 'Download'}</button>
        {/if}
      </section>
      {#if error}<div class="error-message" role="alert"><p>{error}</p><button class="button" onclick={() => picker?.click()}>Choose another image</button></div>{/if}
    </aside>
  </main>
  <footer inert={full} class="app-footer"><span>A small tool from <a href="https://unset.sh">Unset</a>. <a href="https://github.com/unset-sh/fleckwork">Source on GitHub</a></span><span>No account. No image uploads.</span></footer>
</div>
