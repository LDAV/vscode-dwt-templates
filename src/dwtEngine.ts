/**
 * dwtEngine.ts — core logic ported from dwt-update.js
 *
 * Mirrors Dreamweaver template behaviour:
 *  - Template markers:  <!-- TemplateBeginEditable name="X" --> … <!-- TemplateEndEditable -->
 *  - Instance markers:  <!-- InstanceBeginEditable name="X" --> … <!-- InstanceEndEditable -->
 *  - Everything OUTSIDE editable regions is replaced by the template.
 *  - Everything INSIDE  editable regions is preserved from the instance file.
 *  - Everything before <!-- InstanceBegin … --> and from <!-- InstanceEnd --> onwards
 *    is left completely unchanged.
 */

import * as fs   from 'fs';
import * as path from 'path';

export interface UpdateResult {
  file:     string;
  status:   'updated' | 'unchanged' | 'skipped' | 'error';
  message?: string;
}

// ── helpers ───────────────────────────────────────────────────────────────────

/** Recursively collect files matching extensions under dir, skipping known non-content dirs. */
function walk(dir: string, exts: string[], results: string[] = []): string[] {
  const skip = new Set(['node_modules', '.git', 'Templates', 'out']);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip.has(entry.name)) walk(full, exts, results);
    } else if (exts.some(e => entry.name.endsWith(e))) {
      results.push(full);
    }
  }
  return results;
}

/** Extract all editable regions from an instance file → Map<name, content> */
function extractRegions(src: string): Map<string, string> {
  const map = new Map<string, string>();
  const re  = /<!-- InstanceBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- InstanceEndEditable -->/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    map.set(m[1], m[2]);
  }
  return map;
}

/** Extract the preamble: everything before the first <!doctype or <html (fallback for new files). */
function extractPreamble(src: string): string {
  const idx = src.search(/<!doctype\s+html|<html[\s>]/i);
  return idx > 0 ? src.slice(0, idx) : '';
}

/** Read the template path declared in an instance file, resolved against workspaceRoot. */
function extractTemplatePath(src: string, workspaceRoot: string): string | null {
  const m = src.match(/<!-- InstanceBegin template="([^"]+)"/);
  if (!m) return null;
  return path.join(workspaceRoot, m[1]);
}

/**
 * Return the inner content of a template: everything after <html…> and before </html>.
 * This is the portion that gets rebuilt into the instance's middle section.
 */
function extractTemplateInner(tplSrc: string): string {
  const openMatch = tplSrc.match(/<html(?:\s[^>]*)?>/i);
  if (!openMatch) return tplSrc;
  const afterOpen = tplSrc.slice(openMatch.index! + openMatch[0].length);
  const closeIdx  = afterOpen.search(/<\/html>/i);
  return closeIdx === -1 ? afterOpen : afterOpen.slice(0, closeIdx);
}

/**
 * Apply template editable regions to the template's inner content.
 * Returns the rebuilt middle and the set of region names consumed.
 */
function buildMiddle(
  tplInner: string,
  regions:  Map<string, string>,
): { middle: string; consumed: Set<string> } {
  const consumed = new Set<string>();
  const middle   = tplInner.replace(
    /<!-- TemplateBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- TemplateEndEditable -->/g,
    (_, name: string, defaultContent: string) => {
      consumed.add(name);
      const saved = regions.has(name) ? regions.get(name)! : defaultContent;
      return `<!-- InstanceBeginEditable name="${name}" -->${saved}<!-- InstanceEndEditable -->`;
    }
  );
  return { middle, consumed };
}

/**
 * Append orphaned regions (present in the instance but absent from the template) just before
 * <!-- InstanceEnd --> so they survive future update passes unchanged.
 */
function appendOrphaned(middle: string, regions: Map<string, string>, consumed: Set<string>): string {
  const orphaned = [...regions.entries()]
    .filter(([name]) => !consumed.has(name))
    .map(([name, content]) =>
      `<!-- InstanceBeginEditable name="${name}" -->${content}<!-- InstanceEndEditable -->`
    )
    .join('\n');
  return orphaned ? middle + '\n' + orphaned + '\n' : middle;
}

// ── core rebuild ─────────────────────────────────────────────────────────────

/**
 * Rebuild one instance file against the given template source.
 *
 * The file is split into three parts:
 *   before  — everything up to and including <!-- InstanceBegin … -->  (preserved as-is)
 *   middle  — rebuilt from the template's inner content
 *   after   — <!-- InstanceEnd --> and everything that follows          (preserved as-is)
 *
 * Returns the new content string, or null if nothing changed / file doesn't use this template.
 */
function rebuildInstance(
  instancePath:  string,
  tplSrc:        string,
  tplAbsPath:    string,
  workspaceRoot: string,
): string | null {
  const src = fs.readFileSync(instancePath, 'utf8');

  // Only process files that reference this specific template
  const declaredTpl = extractTemplatePath(src, workspaceRoot);
  if (declaredTpl && path.resolve(declaredTpl) !== path.resolve(tplAbsPath)) return null;

  const regions = extractRegions(src);

  const beforeMatch = src.match(/^([\s\S]*?<!-- InstanceBegin[^>]*-->)/i);
  const afterMatch  = src.match(/(<!-- InstanceEnd -->[\s\S]*)$/i);

  let out: string;

  if (beforeMatch && afterMatch) {
    // Normal case: split on existing markers, rebuild only the middle
    const { middle, consumed } = buildMiddle(extractTemplateInner(tplSrc), regions);
    out = beforeMatch[1] + appendOrphaned(middle, regions, consumed) + afterMatch[1];
  } else {
    // First-time application: no markers yet — build fresh from template
    const tplRel   = '/' + path.relative(workspaceRoot, path.resolve(tplAbsPath)).replace(/\\/g, '/');
    const preamble = extractPreamble(src);
    const consumed = new Set<string>();

    out = tplSrc.replace(
      /<!-- TemplateBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- TemplateEndEditable -->/g,
      (_, name: string, defaultContent: string) => {
        consumed.add(name);
        const saved = regions.has(name) ? regions.get(name)! : defaultContent;
        return `<!-- InstanceBeginEditable name="${name}" -->${saved}<!-- InstanceEndEditable -->`;
      }
    );
    out = out.replace(
      /(<html(?:\s[^>]*)?>)/i,
      `$1<!-- InstanceBegin template="${tplRel}" codeOutsideHTMLIsLocked="false" -->`
    );
    out = out.replace(/<\/html>/i, '<!-- InstanceEnd --></html>');
    out = preamble + out;
  }

  if (out === src) return null;
  return out;
}

// ── public API ────────────────────────────────────────────────────────────────

/** Return absolute paths of all template files in <workspaceRoot>/Templates/. */
export function getTemplates(workspaceRoot: string): string[] {
  const tplDir = path.join(workspaceRoot, 'Templates');
  if (!fs.existsSync(tplDir)) return [];
  return fs.readdirSync(tplDir)
    .filter(f => f.includes('.dwt'))
    .map(f => path.join(tplDir, f));
}

/** Return absolute paths of all candidate instance files in the workspace. */
export function getInstanceFiles(workspaceRoot: string): string[] {
  return walk(workspaceRoot, ['.php', '.html', '.htm']);
}

/** Update all instance files for all templates. */
export function updateAllTemplates(workspaceRoot: string): UpdateResult[] {
  const results: UpdateResult[] = [];
  const templates  = getTemplates(workspaceRoot);
  const candidates = getInstanceFiles(workspaceRoot);

  for (const tplPath of templates) {
    const tplSrc = fs.readFileSync(tplPath, 'utf8');
    for (const file of candidates) {
      results.push(_applyTemplate(file, tplSrc, tplPath, workspaceRoot));
    }
  }
  return results;
}

/** Update all instance files for a single template. */
export function updateTemplate(workspaceRoot: string, templatePath: string): UpdateResult[] {
  const tplSrc     = fs.readFileSync(templatePath, 'utf8');
  const candidates = getInstanceFiles(workspaceRoot);
  return candidates.map(file => _applyTemplate(file, tplSrc, templatePath, workspaceRoot));
}

/**
 * Change the template of an instance file to a different one.
 *
 * - Regions matching by name are preserved.
 * - New regions in the new template get their default content.
 * - Orphaned regions (in the file but not in the new template) are kept with their markers.
 * - Everything before <!-- InstanceBegin --> and from <!-- InstanceEnd --> onwards is unchanged,
 *   except the template reference in the InstanceBegin comment is updated.
 */
export function changeFileTemplate(
  workspaceRoot: string,
  instancePath:  string,
  newTplPath:    string,
): UpdateResult {
  const src    = fs.readFileSync(instancePath, 'utf8');
  const tplSrc = fs.readFileSync(newTplPath, 'utf8');
  const tplRel = '/' + path.relative(workspaceRoot, path.resolve(newTplPath)).replace(/\\/g, '/');

  const regions     = extractRegions(src);
  const beforeMatch = src.match(/^([\s\S]*?<!-- InstanceBegin[^>]*-->)/i);
  const afterMatch  = src.match(/(<!-- InstanceEnd -->[\s\S]*)$/i);

  let out: string;

  if (beforeMatch && afterMatch) {
    // Update the template reference in the InstanceBegin comment, preserve everything else
    const before = beforeMatch[1].replace(
      /<!-- InstanceBegin template="[^"]*"/,
      `<!-- InstanceBegin template="${tplRel}"`
    );
    const { middle, consumed } = buildMiddle(extractTemplateInner(tplSrc), regions);
    out = before + appendOrphaned(middle, regions, consumed) + afterMatch[1];
  } else {
    // No existing markers: build fresh from template
    const preamble = extractPreamble(src);
    const consumed = new Set<string>();

    out = tplSrc.replace(
      /<!-- TemplateBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- TemplateEndEditable -->/g,
      (_, name: string, defaultContent: string) => {
        consumed.add(name);
        const saved = regions.has(name) ? regions.get(name)! : defaultContent;
        return `<!-- InstanceBeginEditable name="${name}" -->${saved}<!-- InstanceEndEditable -->`;
      }
    );
    out = out.replace(
      /(<html(?:\s[^>]*)?>)/i,
      `$1<!-- InstanceBegin template="${tplRel}" codeOutsideHTMLIsLocked="false" -->`
    );
    out = out.replace(/<\/html>/i, '<!-- InstanceEnd --></html>');
    out = preamble + out;
  }

  try {
    fs.writeFileSync(instancePath, out, 'utf8');
    return { file: instancePath, status: 'updated' };
  } catch (e) {
    return { file: instancePath, status: 'error', message: (e as Error).message };
  }
}

/** Update a single instance file from its declared template. */
export function updateFile(workspaceRoot: string, instancePath: string): UpdateResult {
  const src     = fs.readFileSync(instancePath, 'utf8');
  const tplPath = extractTemplatePath(src, workspaceRoot);

  if (!tplPath) {
    return { file: instancePath, status: 'skipped', message: 'No InstanceBegin comment found' };
  }
  if (!fs.existsSync(tplPath)) {
    return { file: instancePath, status: 'error', message: `Template not found: ${tplPath}` };
  }

  const tplSrc = fs.readFileSync(tplPath, 'utf8');
  return _applyTemplate(instancePath, tplSrc, tplPath, workspaceRoot);
}

/**
 * Create a new instance file from a template.
 * Editable regions are pre-filled with the template's default content.
 */
export function createInstanceFromTemplate(
  templatePath:  string,
  targetPath:    string,
  workspaceRoot: string,
): void {
  const tplSrc = fs.readFileSync(templatePath, 'utf8');
  const tplRel = '/' + path.relative(workspaceRoot, path.resolve(templatePath)).replace(/\\/g, '/');

  let out = tplSrc;

  out = out.replace(
    /<!-- TemplateBeginEditable name="([^"]+)" -->([\s\S]*?)<!-- TemplateEndEditable -->/g,
    (_, name: string, defaultContent: string) =>
      `<!-- InstanceBeginEditable name="${name}" -->${defaultContent}<!-- InstanceEndEditable -->`
  );
  out = out.replace(
    /(<html(?:\s[^>]*)?>)/i,
    `$1<!-- InstanceBegin template="${tplRel}" codeOutsideHTMLIsLocked="false" -->`
  );
  out = out.replace(/<\/html>/i, '<!-- InstanceEnd --></html>');

  fs.writeFileSync(targetPath, out, 'utf8');
}

// ── internal ──────────────────────────────────────────────────────────────────

function _applyTemplate(
  instancePath:  string,
  tplSrc:        string,
  tplPath:       string,
  workspaceRoot: string,
): UpdateResult {
  try {
    const result = rebuildInstance(instancePath, tplSrc, tplPath, workspaceRoot);
    if (result === null) {
      return { file: instancePath, status: 'unchanged' };
    }
    fs.writeFileSync(instancePath, result, 'utf8');
    return { file: instancePath, status: 'updated' };
  } catch (e) {
    return { file: instancePath, status: 'error', message: (e as Error).message };
  }
}
