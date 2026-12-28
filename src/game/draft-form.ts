// Codex (OpenAI) · Astra. One calibrated reference per club, decade and player.
// This is read-only evidence for played matches. It never rewrites Draft points,
// historical lines, season records, a saved roster or Ultimate Team inventory.
export interface FormFile {
  groups: Record<string,string[]>;
  rows: Record<string,[string,number|null,number|null,number|null,number,number|null,...(number|null)[]]>;
}
export interface DraftForm {
  ht: number | null;
  wt: number | null;
  num: number | null;
  confidence: number;
  overall: number | null;
  skills: Record<string,number>;
}

export function readForm(file: FormFile, id: string): DraftForm | undefined {
  const row=file.rows[id];
  if (!Array.isArray(row)) return;
  const [group,ht,wt,num,coverage,overall,...grades]=row;
  const skills: Record<string,number>={};
  file.groups[group].forEach((k,i)=>{if (grades[i]!=null) skills[k]=grades[i]!});
  return {ht,wt,num,confidence:coverage/100,overall,skills};
}

export function blendGrade(original: number, reference: number | null | undefined, weight: number) {
  return reference == null || !Number.isFinite(reference) || !(weight>0) ? original :
    Math.min(99, Math.max(1, Math.round(original+(reference-original)*Math.min(1,weight))));
}
