/**
 * visualEditor.ts — webview-based visual editor for DWT instance files.
 *
 * Head editable regions (doctitle, head, …) are shown as raw-HTML textareas
 * in a fixed properties bar at the top of the webview.
 *
 * Body editable regions are rendered in-place as contenteditable sections,
 * highlighted with a dashed outline.
 *
 * PHP code (<?php … ?>) is replaced with placeholder HTML comments before
 * rendering and restored when writing changes back to the source file.
 */

import * as vscode from 'vscode';
import * as path   from 'path';
import * as fs     from 'fs';

// ── types ─────────────────────────────────────────────────────────────────────

interface RegionInfo {
  name:    string;
  content: string;
  inHead:  boolean;
}

// Sentinel region name used when the file has no DWT markers and the whole
// <body> is made editable as a single fallback region.
const DWT_BODY_REGION = '__dwt_body__';

// ── panel registry ────────────────────────────────────────────────────────────

const openPanels = new Map<string, vscode.WebviewPanel>();

// ── public entry point ────────────────────────────────────────────────────────

export function openVisualEditor(
  context:       vscode.ExtensionContext,
  document:      vscode.TextDocument,
  workspaceRoot: string,
): void {
  const filePath = document.uri.fsPath;

  // Reveal existing panel if already open
  const existing = openPanels.get(filePath);
  if (existing) { existing.reveal(vscode.ViewColumn.Beside); return; }

  const panel = vscode.window.createWebviewPanel(
    'dwtVisualEditor',
    `Visual: ${path.basename(filePath)}`,
    vscode.ViewColumn.Beside,
    {
      enableScripts:          true,
      retainContextWhenHidden: true,
      localResourceRoots:     [vscode.Uri.file(workspaceRoot)],
    }
  );

  openPanels.set(filePath, panel);

  // PHP placeholder map — rebuilt on each refresh, shared with message handler
  let phpMap = new Map<string, string>();

  // ── render ──
  function refresh(src: string) {
    const result = buildWebviewHtml(src, filePath, workspaceRoot, panel.webview);
    phpMap            = result.phpMap;
    panel.webview.html = result.html;
  }

  refresh(document.getText());

  // ── source → webview sync ──
  let ignoreDocChange = false;
  const docWatcher = vscode.workspace.onDidChangeTextDocument(e => {
    if (e.document.uri.fsPath === filePath && !ignoreDocChange) {
      refresh(e.document.getText());
    }
  });

  // ── webview → source sync ──
  panel.webview.onDidReceiveMessage(
    async (msg: { type: string; region: string; content: string }) => {
      if (msg.type !== 'change') return;

      const restored = restorePHP(msg.content, phpMap);
      const fullText = document.getText();

      let start: number, end: number;

      if (msg.region === DWT_BODY_REGION) {
        const bodyRe = /(<body(?:\s[^>]*)?>)([\s\S]*?)(<\/body>)/i;
        const match  = bodyRe.exec(fullText);
        if (match) {
          start = match.index + match[1].length;
          end   = start + match[2].length;
        } else {
          // Fragment with no literal <body> tag — the whole file (minus any
          // PHP preamble before <!doctype>, mirroring buildWebviewHtml) is the
          // editable region.
          const doctypeIdx = fullText.search(/<!doctype\s+html/i);
          start = doctypeIdx > 0 ? doctypeIdx : 0;
          end   = fullText.length;
        }
      } else {
        const match = editableRegionRe(msg.region, 'i').exec(fullText);
        if (!match) return;
        start = match.index + match[1].length;
        end   = start + match[2].length;
      }

      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(start), document.positionAt(end)),
        restored,
      );

      ignoreDocChange = true;
      await vscode.workspace.applyEdit(edit);
      ignoreDocChange = false;
    },
    undefined,
    context.subscriptions,
  );

  panel.onDidDispose(() => {
    openPanels.delete(filePath);
    docWatcher.dispose();
  });
}

// ── HTML builder ──────────────────────────────────────────────────────────────

function buildWebviewHtml(
  src:           string,
  filePath:      string,
  workspaceRoot: string,
  webview:       vscode.Webview,
): { html: string; phpMap: Map<string, string> } {

  // 1. Escape PHP so it survives the HTML round-trip
  const { escaped, phpMap } = escapePHP(src);

  // 2. Start building the rendered HTML from the escaped source
  let html = escaped;

  // Strip PHP preamble (before <!doctype>) — it can't run in the webview and breaks HTML parsing
  const doctypeIdx = html.search(/<!doctype\s+html/i);
  if (doctypeIdx > 0) html = html.slice(doctypeIdx);

  // Strip only the InstanceBegin template reference and InstanceEnd wrapper comments.
  // NOTE: must NOT match <!-- InstanceBeginEditable … --> (different marker).
  html = html
    .replace(/<!-- InstanceBegin template="[^"]*"[^>]*-->/gi, '')
    .replace(/<!-- InstanceEnd -->/gi, '');

  // 3. Partial files (fragments with no <html>/<head>/<body> scaffold) would
  //    otherwise silently fail every later step that anchors on a literal
  //    <head> or <body> tag — synthesize them so the rest of the pipeline
  //    (region wrapping, CSP injection, script injection) works uniformly.
  html = ensureHtmlScaffold(html);

  // 4. Parse editable regions and whether they live in <head> or <body>
  const regions = parseRegions(html);

  // 5. Head regions: strip markers only (content stays in <head> for proper rendering)
  for (const r of regions.filter(r => r.inHead)) {
    html = html.replace(editableRegionRe(r.name, 'i'), '$2');
  }

  // 6. Body regions: wrap in contenteditable container
  for (const r of regions.filter(r => !r.inHead)) {
    html = html.replace(
      editableRegionRe(r.name, 'i'),
      `<div class="dwt-region" data-region="${r.name}" contenteditable="true">$2</div>`
    );
  }

  // 6b. Fallback: when the file has no editable body region (e.g. a plain
  //     PHP/HTML file with no DWT markers), make the whole <body> editable.
  //     ensureHtmlScaffold() guarantees a <body> tag exists to match against.
  if (!regions.some(r => !r.inHead)) {
    html = html.replace(
      /(<body(?:\s[^>]*)?>)([\s\S]*?)(<\/body>)/i,
      `$1<div class="dwt-region dwt-region--full" data-region="${DWT_BODY_REGION}" contenteditable="true">$2</div>$3`
    );
  }

  // 7. Rewrite local asset paths to webview URIs
  html = rewritePaths(html, filePath, workspaceRoot, webview);

  // 8. Inject CSP, style, and region label script into <head>
  const nonce = makeNonce();
  const csp   = [
    `default-src 'none'`,
    `script-src 'nonce-${nonce}' https:`,
    `style-src ${webview.cspSource} 'unsafe-inline' https:`,
    `img-src ${webview.cspSource} data: https: http:`,
    `font-src ${webview.cspSource} data: https:`,
  ].join('; ');

  html = html.replace(
    /(<head(?:\s[^>]*)?>\s*)/i,
    `$1<meta http-equiv="Content-Security-Policy" content="${csp}">\n${inlineStyle()}\n`
  );

  // 9. Inject script before </body>
  html = html.replace(/<\/body>/i, `${inlineScript(nonce, workspaceRoot)}\n</body>`);

  return { html, phpMap };
}

// ── scaffold synthesis ────────────────────────────────────────────────────────

/**
 * Guarantee a literal <head>…</head> and <body>…</body> exist in the markup.
 * Partial files (fragments with no surrounding <html>/<head>/<body>) would
 * otherwise make every later tag-anchored regex — region wrapping, CSP
 * injection, script injection — silently no-op.
 */
function ensureHtmlScaffold(html: string): string {
  const hasHead = /<head[^>]*>/i.test(html);
  const hasBody = /<body[^>]*>/i.test(html);

  if (!hasBody) {
    html = hasHead
      ? html.replace(/<\/head>/i, '</head>\n<body>') + '\n</body>'
      : `<body>\n${html}\n</body>`;
  }

  if (!hasHead) {
    html = /<body[^>]*>/i.test(html)
      ? html.replace(/<body[^>]*>/i, m => `<head></head>\n${m}`)
      : `<head></head>\n${html}`;
  }

  return html;
}

// ── region parser ─────────────────────────────────────────────────────────────

function parseRegions(html: string): RegionInfo[] {
  const headEnd = html.search(/<\/head>/i);
  const regions: RegionInfo[] = [];
  const re = /<!--\s*(?:Instance|Template)BeginEditable\s+name="([^"]+)"\s*-->([\s\S]*?)<!--\s*(?:Instance|Template)EndEditable\s*-->/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    regions.push({
      name:   m[1],
      content: m[2],
      inHead: headEnd !== -1 && m.index < headEnd,
    });
  }
  return regions;
}

// ── PHP escape / restore ──────────────────────────────────────────────────────

function escapePHP(src: string): { escaped: string; phpMap: Map<string, string> } {
  const phpMap = new Map<string, string>();
  let   id     = 0;
  const escaped = src.replace(/<\?(?:php|=|)\s[\s\S]*?\?>/gi, match => {
    const key = `DWT-PHP-${id++}`;
    phpMap.set(key, match);
    return `<!--${key}-->`;
  });
  return { escaped, phpMap };
}

function restorePHP(html: string, phpMap: Map<string, string>): string {
  return html.replace(/<!--(DWT-PHP-\d+)-->/g, (_, key) => phpMap.get(key) ?? '');
}

// ── asset path rewriting ──────────────────────────────────────────────────────

function rewritePaths(
  html:          string,
  filePath:      string,
  workspaceRoot: string,
  webview:       vscode.Webview,
): string {
  const fileDir = path.dirname(filePath);

  return html.replace(/(src|href|action)="([^"#?]+)"/gi, (match, attr, value: string) => {
    if (/^(https?:|\/\/|data:|mailto:|#)/.test(value)) return match;

    const abs = value.startsWith('/')
      ? path.join(workspaceRoot, value)
      : path.resolve(fileDir, value);

    if (!fs.existsSync(abs)) return match;
    return `${attr}="${webview.asWebviewUri(vscode.Uri.file(abs))}"`;
  });
}

// ── injected HTML fragments ───────────────────────────────────────────────────

function inlineStyle(): string {
  return `<style>
    .dwt-region {
      outline: 2px dashed rgba(0,122,204,.5);
      min-height: 1em;
      position: relative;
      margin-top: 18px;
    }
    .dwt-region:focus-within { outline-color: #007acc; }
    .dwt-region::before {
      content: attr(data-region);
      position: absolute; top: -16px; left: 0;
      font: 10px monospace; color: #007acc;
      background: rgba(0,0,0,.55); padding: 1px 5px;
      pointer-events: none; white-space: nowrap;
    }
    .dwt-region--full::before { content: "page body"; }
  </style>`;
}

function inlineScript(nonce: string, workspaceRoot: string): string {
  const wsRoot = workspaceRoot.replace(/\\/g, '/');
  return `<script nonce="${nonce}">
  (function () {
    const vscode = acquireVsCodeApi();
    const WS_ROOT = ${JSON.stringify(wsRoot)};

    // Convert webview CDN URIs back to root-relative paths before saving.
    // el.innerHTML contains the resolved webview URIs (e.g. https://file%2B.vscode-resource.vscode-cdn.net/...)
    // We must revert them to the original relative paths (e.g. /img/foo.svg).
    function revertWebviewUris(html) {
      return html.replace(/(src|href|action)="([^"]+)"/gi, function(match, attr, val) {
        // Match both https://file%2B.vscode-resource.vscode-cdn.net/... and file+.vscode-resource.vscode-cdn.net/...
        var m = /^https?:\\/\\/[^\\/]*vscode-cdn\\.net(\\/[^"?#]*)/.exec(val);
        if (!m) return match;
        var absPath = decodeURIComponent(m[1]);
        if (!absPath.startsWith(WS_ROOT)) return match;
        var rel = '/' + absPath.slice(WS_ROOT.length).replace(/^\\//, '');
        return attr + '="' + rel + '"';
      });
    }

    function debounce(fn, ms) {
      let t;
      return function (...a) { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    }

    // Body regions — contenteditable
    document.querySelectorAll('.dwt-region[contenteditable]').forEach(el => {
      el.addEventListener('input', debounce(() => {
        vscode.postMessage({ type: 'change', region: el.dataset.region, content: revertWebviewUris(el.innerHTML) });
      }, 600));
    });


  })();
  </script>`;
}

// ── utilities ─────────────────────────────────────────────────────────────────

function escRe(s: string)   { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Build a regex matching a single named editable region, for both Dreamweaver
 * marker styles: InstanceBeginEditable/InstanceEndEditable (instance files) and
 * TemplateBeginEditable/TemplateEndEditable (.dwt template files).
 *
 * Capture groups: 1 = opening marker, 2 = region content, 3 = closing marker.
 */
function editableRegionRe(name: string, flags: string): RegExp {
  return new RegExp(
    `(<!--\\s*(?:Instance|Template)BeginEditable\\s+name="${escRe(name)}"\\s*-->)([\\s\\S]*?)(<!--\\s*(?:Instance|Template)EndEditable\\s*-->)`,
    flags
  );
}
function makeNonce()        { return [...Array(32)].map(() => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.random()*62|0]).join(''); }
