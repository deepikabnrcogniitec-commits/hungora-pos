const fs = require('fs');

const models = {};
for (const f of fs.readdirSync(__dirname)) {
  if (f.endsWith('.js') && !['index.js', '_base.js'].includes(f)) models[f.replace('.js', '')] = require(`./${f}`);
}
module.exports = models;
