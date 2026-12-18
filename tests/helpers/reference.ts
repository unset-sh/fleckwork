import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isBrailleImage,isRecord,isShadeLevels} from '../../src/lib/types.ts';
import type {BrailleImage,RenderInput,ShadeLevels,Theme} from '../../src/lib/types.ts';

interface ReferenceCase {
  options: {characterSize:number;shadeLevels:ShadeLevels;colorStrength:number;theme:Theme};
  expected: BrailleImage;
}
interface Reference {
  provenance:{description:string;sourceHashes:Record<string,string>};
  width:number;height:number;rgba:string;masks:Record<string,string[]>;cases:ReferenceCase[];
}
function isStrings(value:unknown):value is string[]{
  if(!Array.isArray(value))return false;
  const items:unknown[]=value;
  return items.every(item=>typeof item==='string');
}
function isCase(value:unknown):value is ReferenceCase{
  if(!isRecord(value)||!isRecord(value.options))return false;
  const options=value.options;
  return typeof options.characterSize==='number'&&isShadeLevels(options.shadeLevels)
    &&typeof options.colorStrength==='number'&&(options.theme==='dark'||options.theme==='light')
    &&isBrailleImage(value.expected);
}
function isReference(value:unknown):value is Reference{
  if(!isRecord(value)||!isRecord(value.provenance)||!isRecord(value.provenance.sourceHashes)
    ||typeof value.provenance.description!=='string'||!Object.values(value.provenance.sourceHashes).every(hash=>typeof hash==='string')
    ||typeof value.width!=='number'||typeof value.height!=='number'||typeof value.rgba!=='string'
    ||!isRecord(value.masks)||!Object.values(value.masks).every(isStrings)||!Array.isArray(value.cases))return false;
  const cases:unknown[]=value.cases;
  return cases.every(isCase);
}
const decoded:unknown=JSON.parse(await readFile(new URL('../fixtures/selected-density-reference.json',import.meta.url),'utf8'));
assert(isReference(decoded),'The authoritative fixture must match its typed schema.');
export const reference=decoded;
export function masksFor(size:number):Float32Array[]{
  const masks=reference.masks[String(size)];assert(masks,'Fixture masks must exist for this character size.');
  return masks.map(mask=>Float32Array.from(mask,Number));
}
export const base=()=>({width:reference.width,height:reference.height,rgba:Uint8Array.from(Buffer.from(reference.rgba,'base64')),masks:masksFor(4)} satisfies RenderInput);
