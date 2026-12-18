<script lang="ts">
  import { onMount } from 'svelte';
  import { buildFontMasks, FONT_FAMILY } from './lib/font.ts';
  import { decodeImage } from './lib/image.ts';
  import type { DecodedImage } from './lib/image.ts';
  import { drawBraille, exportPNG, exportSVG, exportText, downloadBlob } from './lib/export.ts';
  import type { ExportOptions } from './lib/export.ts';
  import { isRenderResponse, isShadeLevels, SHADE_LEVELS } from './lib/types.ts';
  import type { Background, BrailleImage, ExportFormat, RenderRequest, ShadeLevels } from './lib/types.ts';

  let picker = $state<HTMLInputElement>();
  let canvas = $state<HTMLCanvasElement>();
  let originalCanvas = $state<HTMLCanvasElement>();
  let characterSize = $state(4);
  let colorStrength = $state(100);
  let shades = $state<ShadeLevels>(256);
  let background = $state<Background>('transparent');
  let format = $state<ExportFormat>('png');
  let view = $state<'braille' | 'original'>('braille');
  let source = $state.raw<DecodedImage | null>(null);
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
  const canDownload = $derived(result !== null && !busy && !exporting && revision === completedRevision);

  onMount(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)');
    const change = () => {
      dark = preference.matches;
      if (source && background === 'transparent') convert();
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
    if (canvas && result) {
      try {
        drawBraille(canvas, result, { background, fontFamily: FONT_FAMILY, scale: Math.min(globalThis.devicePixelRatio || 1, 2) });
        canvas.style.width = `${result.width}px`;
      } catch {
        error = 'The preview could not be drawn. Try opening the picture again.';
      }
    }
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
    status = 'Rendering Braille…';
    try {
      const { masks } = await buildFontMasks(characterSize);
      if (ticket !== revision) return;
      const rgba = image.rgba.slice();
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
          result = response.result;
          completedRevision = ticket;
          busy = false;
          status = 'Ready to download.';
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
      const request: RenderRequest = { id: ticket, type: 'render', input: {
        rgba, width: image.width, height: image.height, characterSize,
        shadeLevels: shades, colorStrength,
        theme: background === 'light' || (background === 'transparent' && !dark) ? 'light' : 'dark', masks,
      } };
      worker.postMessage(request, [rgba.buffer]);
    } catch (cause) {
      if (ticket !== revision) return;
      error = cause instanceof Error ? cause.message : 'Rendering failed. Try opening the picture again.';
      busy = false;
      status = '';
    }
  }

  async function download(): Promise<void> {
    if (!canDownload || !result) return;
    const image = result;
    exporting = true;
    error = '';
    try {
      const options: ExportOptions = { background, fontFamily: FONT_FAMILY, scale: 2 };
      const blob = format === 'png' ? await exportPNG(image, options) : format === 'svg' ? exportSVG(image, options) : exportText(image);
      downloadBlob(blob, `braille-art.${format === 'text' ? 'txt' : format}`);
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

  function changeBackground(value: string): void {
    if (value === 'transparent' || value === 'dark' || value === 'light') {
      background = value;
      void convert();
    }
  }
</script>

<svelte:window onpaste={paste} ondragover={guardFileDrag} ondrop={guardFileDrop} ondragend={resetDrag} onblur={resetDrag} onkeydown={(event) => { if (event.key === 'Escape') resetDrag(); }} ondragleave={(event) => { if (event.relatedTarget === null && (event.target === document.documentElement || event.target === document.body || event.target === document)) resetDrag(); }} />

<svelte:head><meta name="description" content="Turn pictures into detailed Braille character art. Images are processed in your browser." /></svelte:head>

<div class="app-shell">
  <header class="app-header">
    <div>
      <h1>Fleckwork</h1>
      <p>Turn pictures into Braille art.</p>
    </div>
    <button class="button" onclick={() => picker?.click()}>Open image</button>
    <input hidden type="file" accept="image/png,image/jpeg,image/webp" bind:this={picker} aria-label="Open a PNG, JPEG or WebP image" onchange={(event) => { openFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
  </header>

  <main class="workspace">
    <section class={['preview-panel', { 'is-file-drag': dragging }]} aria-label="Image preview" aria-busy={busy}>
      <div class="preview-toolbar">
        <span class="file-label">{filename || 'Preview'}</span>
        <fieldset class="view-picker" disabled={!hasImage}>
          <legend class="visually-hidden">Preview mode</legend>
          <label><input type="radio" name="view" value="braille" bind:group={view} />Braille</label>
          <label><input type="radio" name="view" value="original" bind:group={view} />Original</label>
        </fieldset>
      </div>
      <div class="preview-stage" role="region" aria-label="Picture drop area" ondragenter={dragEnter} ondragover={dragOver} ondragleave={dragLeave} ondrop={drop}>
        {#if dragging}<div class="drop-hint" aria-hidden="true"><span>{hasImage ? 'Drop to replace image' : 'Drop image here'}</span></div>{/if}
        {#if !hasImage}
          <div class="empty-state">
            <div class="braille-mark" aria-hidden="true">⠿⠄⢀⣾</div>
            <h2>Open a picture to begin</h2>
            <p>Drop it here, or paste from your clipboard.</p>
            <p class="file-limits">PNG, JPEG or WebP · up to 10 MB and 40 megapixels</p>
          </div>
        {/if}
        <canvas bind:this={canvas} hidden={!hasImage || view !== 'braille' || !result} aria-label="Your image rendered with Braille characters">Your picture rendered as Braille character art.</canvas>
        <canvas bind:this={originalCanvas} hidden={!hasImage || view !== 'original'} aria-label="Original image">Your original picture.</canvas>
        {#if hasImage && !result && view === 'braille'}<p class="preparing">Preparing your first preview…</p>{/if}
      </div>
      <div class="preview-footer"><span role="status" aria-live="polite">{status || 'Images stay in your browser.'}</span>{#if result}<span>{result.columns} × {result.rows} characters</span>{/if}</div>
    </section>

    <aside class="controls" aria-label="Image controls">
      <section class="control-section">
        <h2>Image</h2>
        <fieldset class="image-controls" disabled={!hasImage || decoding}>
          <label class="field" for="character-size"><span>Character size <output for="character-size">{characterSize} px</output></span><input id="character-size" type="range" min="4" max="12" step="1" value={characterSize} oninput={(event) => { characterSize = event.currentTarget.valueAsNumber; convert(); }} /></label>
          <label class="field" for="colour-strength"><span>Colour strength <output for="colour-strength">{colorStrength}%</output></span><input id="colour-strength" type="range" min="0" max="100" step="1" value={colorStrength} oninput={(event) => { colorStrength = event.currentTarget.valueAsNumber; convert(); }} /></label>
          <details>
            <summary>More options</summary>
            <label class="field" for="shade-levels"><span>Shade levels</span><select id="shade-levels" value={shades} onchange={(event) => changeShades(event.currentTarget.value)}>{#each SHADE_LEVELS as level (level)}<option value={level}>{level === 'continuous' ? 'Continuous' : level}</option>{/each}</select></label>
          </details>
        </fieldset>
      </section>

      <section class="control-section export-section" aria-label="Download options">
        <h2>Export</h2>
        <label class="field" for="export-background"><span>Background</span><select id="export-background" value={background} onchange={(event) => changeBackground(event.currentTarget.value)} disabled={!hasImage || decoding}><option value="transparent">Transparent</option><option value="dark">Dark</option><option value="light">Light</option></select></label>
        <label class="field" for="export-format"><span>Format</span><select id="export-format" bind:value={format}><option value="png">PNG image</option><option value="svg">SVG text</option><option value="text">Plain text</option></select></label>
        <p class="format-note">{format === 'text' ? 'Text keeps the characters, without colour.' : format === 'svg' ? 'SVG keeps editable text. Its appearance depends on the symbol font in the viewer.' : 'PNG keeps the rendered appearance, at twice the preview resolution.'}</p>
        <button class="button primary download" onclick={download} disabled={!canDownload}>{exporting ? 'Preparing…' : 'Download'}</button>
      </section>
      {#if error}<div class="error-message" role="alert"><p>{error}</p><button class="button" onclick={() => picker?.click()}>Choose another image</button></div>{/if}
    </aside>
  </main>
  <footer class="app-footer"><span>A small tool from <a href="https://unset.sh">Unset</a>. <a href="https://github.com/unset-sh/fleckwork">Source on GitHub</a></span><span>No account. No image uploads.</span></footer>
</div>
