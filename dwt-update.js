#!/usr/bin/env node
/**
 * dwt-update.js — Dreamweaver Template updater for VSCode
 *
 * Usage:
 *   node dwt-update.js                          → update all instance files for all templates
 *   node dwt-update.js Templates/foo.dwt        → update only files using that template
 *   node dwt-update.js path/to/instance.php     → update only that specific file
 *
 * Rules (mirrors Dreamweaver behaviour):
 *  - Template markers:  <!-- TemplateBeginEditable name="X" --> … <!-- TemplateEndEditable -->
 *  - Instance markers:  <!-- InstanceBeginEditable name="X" --> … <!-- InstanceEndEditable -->
 *  - Everything OUTSIDE editable regions is replaced by the template.
 *  - Everything INSIDE editable regions is preserved from the instance file.
 *  - PHP/code before <!doctype (codeOutsideHTMLIsLocked="false") is preserved.
 */

'use strict';

const fs   = require('fs');
const path = require('path');

// ── helpers ──────────────────────────────────────────────────────────────────

const ROOT = path.resolve(__dirname);

/** Recursively collect files matching extensions under dir */
function walk(dir, exts, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // skip node_modules, .git, Templates itself
      if (['node_modules', '.git', 'Templates'].includes(entry.name)) continue;
      walk(full, exts, results);
    } else if (exts.some(e => entry.name.endsWith(e))) {
      results.push(full);
    }
  }
  return results;
}

/** Extract all editable regions from an instance file.
 *  Returns Map<name, content> */
function extractRegions(src) {
  const map = new Map();
  const re = /<!-- InstanceBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- InstanceEndEditable -->/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    map.set(m[1], m[2]);
  }
  return map;
}

/** Extract the preamble: everything before the first <!doctype or <html */
function extractPreamble(src) {
  const idx = src.search(/<!doctype\s+html|<html[\s>]/i);
  return idx > 0 ? src.slice(0, idx) : '';
}

/** Read template path declared in instance file, relative to ROOT.
 *  e.g.  /Templates/controlloGen3bs4.dwt  → <ROOT>/Templates/controlloGen3bs4.dwt */
function extractTemplatePath(src) {
  const m = src.match(/<!-- InstanceBegin template="([^"]+)"/);
  if (!m) return null;
  // path starts with '/' → relative to ROOT
  return path.join(ROOT, m[1]);
}

// ── core rebuild ─────────────────────────────────────────────────────────────

/**
 * Rebuild an instance file by applying fresh template + saved editable regions.
 * Returns the new file content (string), or null if nothing changed.
 */
function rebuildInstance(instancePath, tplSrc, tplRelPath) {
  const src = fs.readFileSync(instancePath, 'utf8');

  // Only process files that reference this template
  const declaredTpl = extractTemplatePath(src);
  if (declaredTpl && path.resolve(declaredTpl) !== path.resolve(tplRelPath)) return null;

  const regions  = extractRegions(src);
  const preamble = extractPreamble(src);

  // Build new content from template
  let out = tplSrc;

  // 1. Replace TemplateBeginEditable regions with saved instance content
  out = out.replace(
    /<!-- TemplateBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- TemplateEndEditable -->/g,
    (_, name, defaultContent) => {
      const saved = regions.has(name) ? regions.get(name) : defaultContent;
      return `<!-- InstanceBeginEditable name="${name}" -->${saved}<!-- InstanceEndEditable -->`;
    }
  );

  // 2. Inject InstanceBegin after <html (handle attributes like <html lang="it">)
  const tplRelForComment = '/' + path.relative(ROOT, path.resolve(tplRelPath)).replace(/\\/g, '/');
  out = out.replace(
    /(<html(?:\s[^>]*)?>)/i,
    `$1<!-- InstanceBegin template="${tplRelForComment}" codeOutsideHTMLIsLocked="false" -->`
  );

  // 3. Inject InstanceEnd before </html>
  out = out.replace(/<\/html>/i, '<!-- InstanceEnd --></html>');

  // 4. Prepend preamble (PHP block etc.)
  out = preamble + out;

  if (out === src) return null; // nothing changed
  return out;
}

// ── main ─────────────────────────────────────────────────────────────────────

function run() {
  const arg = process.argv[2];

  // Case 1: update a specific instance file
  if (arg && !arg.endsWith('.dwt')) {
    const instancePath = path.resolve(arg);
    if (!fs.existsSync(instancePath)) {
      console.error(`File not found: ${instancePath}`);
      process.exit(1);
    }
    const src       = fs.readFileSync(instancePath, 'utf8');
    const tplPath   = extractTemplatePath(src);
    if (!tplPath) {
      console.error(`No InstanceBegin template comment found in ${arg}`);
      process.exit(1);
    }
    if (!fs.existsSync(tplPath)) {
      console.error(`Template not found: ${tplPath}`);
      process.exit(1);
    }
    const tplSrc = fs.readFileSync(tplPath, 'utf8');
    const result = rebuildInstance(instancePath, tplSrc, tplPath);
    if (result === null) {
      console.log(`  (no changes) ${path.relative(ROOT, instancePath)}`);
    } else {
      fs.writeFileSync(instancePath, result, 'utf8');
      console.log(`  updated      ${path.relative(ROOT, instancePath)}`);
    }
    return;
  }

  // Determine which templates to process
  let templates = [];
  if (arg && arg.endsWith('.dwt')) {
    const tplPath = path.resolve(arg);
    if (!fs.existsSync(tplPath)) {
      console.error(`Template not found: ${tplPath}`);
      process.exit(1);
    }
    templates = [tplPath];
  } else {
    const tplDir = path.join(ROOT, 'Templates');
    if (!fs.existsSync(tplDir)) {
      console.error(`Templates/ folder not found at ${tplDir}`);
      process.exit(1);
    }
    templates = fs.readdirSync(tplDir)
      .filter(f => f.endsWith('.dwt'))
      .map(f => path.join(tplDir, f));
  }

  // Collect candidate instance files
  const candidates = walk(ROOT, ['.php', '.html', '.htm']);

  for (const tplPath of templates) {
    const tplSrc    = fs.readFileSync(tplPath, 'utf8');
    const tplLabel  = path.relative(ROOT, tplPath);
    let   updated   = 0;
    let   unchanged = 0;

    console.log(`\nTemplate: ${tplLabel}`);

    for (const file of candidates) {
      try {
        const result = rebuildInstance(file, tplSrc, tplPath);
        if (result === null) {
          unchanged++;
        } else {
          fs.writeFileSync(file, result, 'utf8');
          console.log(`  updated   ${path.relative(ROOT, file)}`);
          updated++;
        }
      } catch (e) {
        console.error(`  ERROR     ${path.relative(ROOT, file)}: ${e.message}`);
      }
    }

    console.log(`  → ${updated} updated, ${unchanged} unchanged (of ${candidates.length} scanned)`);
  }
}

run();
