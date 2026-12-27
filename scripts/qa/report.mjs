// Codex (OpenAI) · optional, inline local game captures for reviewing a
// build on a runner without a desktop. Never export saves or browser state.
import { launch } from './browser.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
export async function reviewImages(root, names) {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => r.abort());
    const files = readdirSync(root);
    for (const file of files) {
      if (!/^[a-z0-9_-]+\.png$/i.test(file) || !names.includes(file.slice(0,-4))) continue;
      const encoded = readFileSync(path.join(root,file)).toString('base64');
      const jpeg = await page.evaluate(async bytes => {
        const src = new Image();
        src.src = 'data:image/png;base64,' + bytes;
        await src.decode();
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 970 / Math.max(src.width, src.height));
        canvas.width = Math.round(scale * src.width);
        canvas.height = Math.round(scale * src.height);
        canvas.getContext('2d').drawImage(src,0,0,canvas.width,canvas.height);
        return canvas.toDataURL('image/jpeg',.8).split(',')[1];
      },encoded);
      console.log('::group::Local capture · ' + file);
      for (let i=0; i<jpeg.length; i+=3200) console.log('Image · '+ file +' · '+jpeg.slice(i,i+3200));
      console.log('::endgroup::');
    }
  } finally {
    await browser.close();
  }
}
