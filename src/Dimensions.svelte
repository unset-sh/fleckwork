<script lang="ts">
  import {automatic,type SizeChoice,type Dimensions} from './lib/size.ts';
  let {label,choice,current,limit,change,grid=false}:{
    label:string;choice:SizeChoice;current:Dimensions;limit:Dimensions;
    change:(value:SizeChoice)=>void;grid?:boolean
  }=$props();
  const axes=['width','height'] as const;
  function update(input:HTMLInputElement,axis:keyof Dimensions){
    const value=Math.max(1,Math.min(limit[axis],Math.round(input.valueAsNumber)||current[axis]));
    change({...choice,...current,axis,[axis]:value});
    input.value=String(value);
  }
</script>
<div class="control-title">
  <h2>{label}</h2>
  <button disabled={!choice.width && choice.linked} onclick={()=>change(automatic())} aria-label={'Reset '+label}>Auto</button>
</div>
<div class="dimensions">
  {#each axes as axis}
    <label>{axis==='width' ? grid?'Columns':'Width (px)' : grid?'Rows':'Height (px)'}
      <input type="number" min="1" max={limit[axis]} value={current[axis]}
        onchange={event=>update(event.currentTarget,axis)}
        onkeydown={event=>{if(event.key==='Enter') event.currentTarget.blur()}}/>
    </label>
  {/each}
</div>
<label class="lock"><input type="checkbox" checked={choice.linked}
  onchange={event=>change({...choice,linked:event.currentTarget.checked})}/>Keep proportions</label>
<style>
  .dimensions { display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:13px; }
  label { min-width:0; }
  input[type=number] { display:block; width:100%; margin-top:6px; padding:8px; font:inherit; background:var(--surface); border:1px solid var(--border); border-radius:6px; }
  .lock { display:flex; align-items:center; gap:7px; font-size:12px; margin:12px 0 18px; }
  .lock input { margin:0; }
</style>
