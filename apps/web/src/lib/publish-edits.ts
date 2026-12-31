import type {CampusDataset} from '@kampusone/map-engine';
import type {MapPatch} from './shared-map';
import {campusOne} from './editor';

/** Keep private notes, pictures and working timestamps out of the student map. */
export const forApp = (dataset: Pick<CampusDataset,'features'>) => ({
  type: 'FeatureCollection' as const,
  features: dataset.features.map(f=>({
    type:'Feature' as const,geometry:f.geometry,
    properties:{...f.properties,photos:undefined,info:undefined,updatedAt:undefined},
  })),
});

interface Checked {
  stamp?:string;
  left:number;
  removing:number;
  published:boolean;
  boundary:boolean;
}

/** Only the upserts in this save go live. A deploy retains the review step for removals and outlines. */
export async function publishEdits(campusId:string, patch:MapPatch, send=campusOne) {
  const review='Saved for the team. Review these changes in Deploy live.';
  if(patch.deletes.length||patch.upserts.some(f=>f.properties.kind==='boundary'))return review;
  if(!patch.upserts.length)return 'Saved for the team.';
  const url=`map-editor/campuses/${campusId}/deploy`;
  const changes={mode:'changes',dataset:forApp({features:patch.upserts})};
  const result=await send<Checked>(url,changes);
  if(!result.ok)return 'Saved for the team. '+result.error;
  const {stamp,left,removing,boundary}=result.data;
  if(!stamp||left!==0||removing!==0||boundary)return review;
  const live=await send<Checked>(url,{...changes,publish:{stamp}});
  if(!live.ok)return 'Saved for the team. '+live.error;
  return live.data.published?'Published to KampusOne. Open campus maps refresh within 20 seconds.':review;
}
