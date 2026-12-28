// Codex (OpenAI). Both users of the soccer draft numbers are behind the sport's
// lazy boundary. The played eleven and its portraits share the same small lookup.
import raw from '../../data/astra/draft-soccer.json?raw';
import { readForm, type FormFile } from '../draft-form';

const file: FormFile = JSON.parse(raw);
export function pitchForm(id: string) {
  return readForm(file, id);
}
