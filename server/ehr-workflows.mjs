import { readFileSync } from 'node:fs';

// Only reviewed, user-facing procedures belong in Help or the AI context.
// Keep simulations, workbook exports and local review artefacts out of both.
const categories = {
  admission: 'Patsiendi leidmine ja vastuvõtt',
  clinical: 'Haiguslugu, õendus ja koostöö',
  orders: 'Analüüsid, uuringud ja ravimid',
  specialties: 'Erialade töövood',
  discharge: 'Üleviimine, väljakirjutamine ja surm',
  administration: 'Andmevahetus, arveldus ja haldus',
  scenarios: 'Näited eri rollide koostööst',
};
const files = Object.entries(categories).map(([name, category]) => ({ file: 'docs/workflows/' + name + '.md', category }));
export const workflowFiles = files.map(item => item.file);

export function readWorkflows() {
  const articles = [];
  for (const { file, category } of files) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    let group;
    for (const part of source.split(/(?=^#{2,3} )/m)) {
      if (part.startsWith('## ')) group = part.slice(3).trim();
      if (!part.startsWith('### ')) continue;
      const [heading, metadata, ...lines] = part.trim().split('\n');
      const match = metadata.match(/^<!-- ([-\d, ]+) \| (.+) -->$/);
      if (!group || !match) throw new Error('Missing workflow group or keywords in ' + file + ' ' + heading);
      const tasks = match[1] === '-' ? [] : match[1].split(',').map(Number);
      articles.push({ category, group, heading: heading.slice(4), tasks, keywords: match[2], steps: lines.join('\n').trim() });
    }
  }
  return articles;
}

export function workflowManual(articles) {
  const parts = ['# Töövood', 'Vali teema ja tegevus või otsi märksõna. Nähtavad toimingud sõltuvad töövaatest, õigustest ja kirje olekust. Kasuta ainult väljamõeldud andmeid.'];
  let category, group;
  for (const article of articles) {
    if (category !== article.category) {
      category = article.category;
      parts.push('## ' + category);
    }
    if (group !== article.group) {
      group = article.group;
      parts.push('### ' + group);
    }
    parts.push('#### ' + article.heading, article.steps);
  }
  return parts.join('\n\n');
}
