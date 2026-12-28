// Config: reads character_config.yaml (Riko-style YAML subset) and .env files.
import fs from 'node:fs';
import path from 'node:path';

// Parse the YAML shape Riko's character_config.yaml uses: top-level and one-level nested maps,
// scalars, and literal/folded block scalars (| and >). Inline comments and simple quotes included.
export function parseYaml(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const root = {};
  const stack = [{ indent: -1, node: root }];

  const stripComment = (s) => {
    let quote = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) { if (ch === quote && s[i - 1] !== '\\') quote = null; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
    }
    return s.trimEnd();
  };

  const scalar = (raw) => {
    const v = raw.trim();
    if (v.length >= 2 && v[0] === '"' && v.at(-1) === '"') {
      return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    }
    if (v.length >= 2 && v[0] === "'" && v.at(-1) === "'") return v.slice(1, -1).replace(/''/g, "'");
    if (/^(true|yes|on)$/i.test(v)) return true;
    if (/^(false|no|off)$/i.test(v)) return false;
    if (/^(null|~)$/i.test(v) || v === '') return null;
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v)) return Number(v);
    return v;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    while (stack.length > 1 && indent <= stack.at(-1).indent) stack.pop();
    const parent = stack.at(-1).node;
    const m = /^([A-Za-z0-9_.-]+):(?:[ \t]+(.*))?$/.exec(stripComment(trimmed));
    if (!m) throw new Error(`character_config.yaml line ${i + 1}: expected "key: value"`);
    const key = m[1];
    const value = m[2] === undefined ? '' : m[2].trim();

    if (value === '|' || value === '>' || value === '|-' || value === '>-') {
      const block = [];
      let minIndent = Infinity;
      let j = i + 1;
      for (; j < lines.length; j++) {
        const l = lines[j];
        if (!l.trim()) { block.push(''); continue; }
        const ind = l.length - l.trimStart().length;
        if (ind <= indent) break;
        minIndent = Math.min(minIndent, ind);
        block.push(l);
      }
      const body = block.map((l) => (l.trim() ? l.slice(minIndent === Infinity ? 0 : minIndent) : '')).join('\n').replace(/\n+$/, '');
      parent[key] = value.startsWith('>') ? body.replace(/(?<!\n)\n(?!\n)/g, ' ') : body;
      i = j - 1;
      continue;
    }
    if (value === '') {
      const child = {};
      parent[key] = child;
      stack.push({ indent, node: child });
      continue;
    }
    parent[key] = scalar(value);
  }
  return root;
}

// Loads KEY=value pairs from .env files into env (existing environment variables win).
export function loadEnv(files, env = process.env) {
  for (const file of files) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(t);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (env[m[1]] === undefined || env[m[1]] === '') env[m[1]] = v;
    }
  }
  return env;
}

export function loadConfig(dir) {
  const file = path.join(dir, 'character_config.yaml');
  const cfg = parseYaml(fs.readFileSync(file, 'utf8'));
  cfg.base_url = (cfg.base_url || 'https://api.openai.com/v1').replace(/\/+$/, '');
  cfg.history_file = cfg.history_file || 'chat_history.json';
  cfg.history_limit = Number.isFinite(cfg.history_limit) ? Math.max(2, cfg.history_limit) : 40;
  cfg.name = cfg.name || 'Hana';
  return cfg;
}

export function needKey(env, name, why) {
  if (!env[name]) throw new Error(`${name} is missing. Add it to .env (needed for ${why}).`);
}
