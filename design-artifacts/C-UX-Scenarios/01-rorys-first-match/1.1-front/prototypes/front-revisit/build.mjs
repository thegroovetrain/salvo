// Writes one small HTML file per mock variant beside proto.css / proto.js.
// Run from this folder: `node build.mjs`.
import { writeFileSync } from 'node:fs';

const V = {
  'today-front': { bar: 'today' },
  'dock-front': { bar: 'dock' },
  'dock-plain-6': { bar: 'dock', page: 'plain', items: 6 },
  'stack-front': { bar: 'stack' },
  'stack-plain-6': { bar: 'stack', page: 'plain', items: 6 },
  'menu-front': { bar: 'menu', front: 'title' },
  'menu-front-open': { bar: 'menu', front: 'title', open: 1 },
  'menu-front-guide': { bar: 'menu', front: 'title', open: 2 },
  'menu-plain': { bar: 'menu', page: 'plain' },
  'rail-front': { bar: 'rail' },
  'rail-plain-6': { bar: 'rail', page: 'plain', items: 6 },
  'front-title': { front: 'title' },
  'front-left': { front: 'left' },
  'front-side': { front: 'side' },
};

for (const [name, opt] of Object.entries(V)) {
  writeFileSync(
    new URL(`./${name}.html`, import.meta.url),
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1366">
<title>Hullcracker.io mock: ${name}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;600;700;800&family=Geist+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="proto.css">
</head>
<body>
<script>window.OPT = ${JSON.stringify(opt)};</script>
<script src="proto.js"></script>
</body>
</html>
`,
  );
}
