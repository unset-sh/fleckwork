<script lang="ts">
  import {controls,depths,initialInk,type Depth,type InkGrid} from './lib/ink.ts';
  import {inkANSI,inkHTML,inkSVG} from './lib/inkExport.ts';
  import {downloadBlob} from './lib/export.ts';

  let {settings=$bindable(),depth=$bindable(),paper=$bindable(),art,text,disabled}:{
    settings:typeof initialInk;depth:Depth;paper:string;art:InkGrid;text:string;disabled:boolean
  }=$props();
  let background=$state<'Light'|'Dark'|'Custom'>(paper==='#fffefa'?'Light':paper==='#0d141f'?'Dark':'Custom');
  let custom=$state(paper==='#fffefa'||paper==='#0d141f'?'#23344c':paper);
  let message=$state('');
  async function copy(){
    const current=art;
    try{
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain':new Blob([text],{type:'text/plain'}),
        'text/html':new Blob([inkHTML(current)],{type:'text/html'})
      })]);
      if(current===art)message='Copied rich text with a plain-text fallback.';
    }catch{
      if(current===art)message='Rich copy is unavailable. Save HTML or use Copy text.';
    }
  }
  function save(format:'svg'|'html'|'ans'){
    const [content,type]=format==='svg' ? [inkSVG(art),'image/svg+xml']
      : format==='html' ? ['<!doctype html><meta charset="utf-8"><title>Character art</title>'+inkHTML(art),'text/html']
      : [inkANSI(art),'text/plain'];
    downloadBlob(new Blob([content],{type:type+';charset=utf-8'}),'colour-art.'+format);
  }
</script>

<fieldset {disabled} class="ink-panel">
  <legend>Text colour</legend>
  <div class="text-options">
    <label>Background
      <select id="ink-background" bind:value={background} onchange={e=>{
        const choice=e.currentTarget.value;
        paper=choice==='Custom'?custom:choice==='Light'?'#fffefa':'#0d141f';
      }}>
        <option>Light</option><option>Dark</option><option>Custom</option>
      </select>
    </label>
    {#if background==='Custom'}
      <label>Custom background<input type="color" value={custom} oninput={e=>paper=custom=e.currentTarget.value}/></label>
    {/if}
    <label>Colour depth
      <select bind:value={depth} id="ink-depth">
        {#each depths as d}<option value={d}>{d==='Truecolor'?'Truecolour':d+' colours'}</option>{/each}
      </select>
    </label>
  </div>
  <div class="ink-sliders">
    {#each controls as [key,label,max]}
      <label class="field"><span>{label}<output>{settings[key]}%</output></span>
        <input id={'ink-'+key} type="range" min="0" {max} bind:value={settings[key]}/>
      </label>
    {/each}
  </div>
  <div class="text-options">
    <button class="button" onclick={copy}>Copy rich text</button>
    <button class="button" onclick={()=>save('svg')}>Save SVG</button>
    <button class="button" onclick={()=>save('html')}>Save HTML</button>
    <button class="button" onclick={()=>save('ans')}>Save ANSI</button>
  </div>
  <p>Use SVG for a README, HTML for the web or ANSI for a terminal. Indexed palettes vary by terminal.</p>
  <span role="status">{message}</span>
</fieldset>

<style>
  .ink-panel { padding:12px 0; border:0; min-width:0; margin:12px 0 0; }
  legend { font-size:14px;font-weight:600;padding:0; }
  .ink-sliders { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:10px 20px; }
  input[type=color] {display:block;margin-top:4px;}
</style>
