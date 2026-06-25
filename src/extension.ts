import * as vscode from 'vscode';
import * as path   from 'path';
import * as fs     from 'fs';
import { openVisualEditor } from './visualEditor';
import { DwtRegionLockManager } from './regionLock';
import {
  getTemplates,
  updateAllTemplates,
  updateTemplate,
  updateFile,
  changeFileTemplate,
  createInstanceFromTemplate,
  UpdateResult,
} from './dwtEngine';

// ── activation ────────────────────────────────────────────────────────────────

export function activate(context: vscode.ExtensionContext): void {
  const out = vscode.window.createOutputChannel('DWT Templates');
  context.subscriptions.push(out);
  const lockManager = new DwtRegionLockManager();
  context.subscriptions.push(lockManager);

  context.subscriptions.push(
    vscode.commands.registerCommand('dwt.updateAll',         () => cmdUpdateAll(out, lockManager)),
    vscode.commands.registerCommand('dwt.updateCurrentFile', () => cmdUpdateCurrentFile(out, lockManager)),
    vscode.commands.registerCommand('dwt.updateTemplate',    () => cmdUpdateTemplate(out, lockManager)),
    vscode.commands.registerCommand('dwt.changeTemplate',    () => cmdChangeTemplate(out, lockManager)),
    vscode.commands.registerCommand('dwt.newFromTemplate',   (uri?: vscode.Uri) => cmdNewFromTemplate(uri)),
    vscode.commands.registerCommand('dwt.openVisualEditor',  () => cmdOpenVisualEditor(context)),
    vscode.commands.registerCommand('dwt.toggleLock',        () => cmdToggleLock()),
  );
}

export function deactivate(): void {}

// ── helpers ───────────────────────────────────────────────────────────────────

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function reportResults(out: vscode.OutputChannel, results: UpdateResult[]): void {
  const updated   = results.filter(r => r.status === 'updated');
  const errors    = results.filter(r => r.status === 'error');

  out.show(true);
  out.appendLine('');
  out.appendLine(`── DWT update ──────────────────────────────`);

  for (const r of updated) {
    out.appendLine(`  updated   ${r.file}`);
  }
  for (const r of errors) {
    out.appendLine(`  ERROR     ${r.file}: ${r.message}`);
  }
  out.appendLine(
    `  → ${updated.length} updated, ` +
    `${results.filter(r => r.status === 'unchanged').length} unchanged, ` +
    `${errors.length} errors`
  );

  if (errors.length > 0) {
    vscode.window.showWarningMessage(
      `DWT: ${updated.length} updated, ${errors.length} error(s) — see Output panel.`
    );
  } else {
    vscode.window.showInformationMessage(
      `DWT: ${updated.length} file(s) updated.`
    );
  }
}

async function pickTemplate(root: string): Promise<string | undefined> {
  const templates = getTemplates(root);
  if (templates.length === 0) {
    vscode.window.showErrorMessage('No .dwt templates found in Templates/');
    return undefined;
  }

  const items: vscode.QuickPickItem[] = templates.map(t => ({
    label:       path.basename(t),
    description: path.relative(root, t),
    detail:      t,
  }));

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: 'Select a DWT template',
    matchOnDescription: true,
  });

  return picked?.detail;
}

// ── commands ──────────────────────────────────────────────────────────────────

async function cmdUpdateAll(out: vscode.OutputChannel, lockManager: DwtRegionLockManager): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  lockManager.beginExternalUpdate();

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'DWT: updating all templates…', cancellable: false },
      async () => {
        const results = updateAllTemplates(root);
        reportResults(out, results);
      }
    );
  } finally {
    lockManager.endExternalUpdate();
  }
}

async function cmdUpdateCurrentFile(out: vscode.OutputChannel, lockManager: DwtRegionLockManager): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  const editor = vscode.window.activeTextEditor;
  if (!editor) { vscode.window.showErrorMessage('No file is currently open.'); return; }

  lockManager.beginExternalUpdate();

  try {
    const filePath = editor.document.uri.fsPath;
    const result   = updateFile(root, filePath);
    reportResults(out, [result]);
  } finally {
    lockManager.endExternalUpdate();
  }
}

async function cmdChangeTemplate(out: vscode.OutputChannel, lockManager: DwtRegionLockManager): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  const editor = vscode.window.activeTextEditor;
  if (!editor) { vscode.window.showErrorMessage('No file is currently open.'); return; }

  const filePath = editor.document.uri.fsPath;

  const templatePath = await pickTemplate(root);
  if (!templatePath) return;

  // Save the document first so we read its latest content
  if (editor.document.isDirty) {
    await editor.document.save();
  }

  lockManager.beginExternalUpdate();

  try {
    const result = changeFileTemplate(root, filePath, templatePath);
    reportResults(out, [result]);

    if (result.status === 'updated') {
      // Close and reopen the document so the editor shows the new content from disk
      const uri = editor.document.uri;
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      const doc = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(doc);
    }
  } finally {
    lockManager.endExternalUpdate();
  }
}

async function cmdUpdateTemplate(out: vscode.OutputChannel, lockManager: DwtRegionLockManager): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  const templatePath = await pickTemplate(root);
  if (!templatePath) return;

  lockManager.beginExternalUpdate();

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `DWT: updating instances of ${path.basename(templatePath)}…`,
        cancellable: false,
      },
      async () => {
        const results = updateTemplate(root, templatePath);
        reportResults(out, results);
      }
    );
  } finally {
    lockManager.endExternalUpdate();
  }
}

async function cmdNewFromTemplate(folderUri?: vscode.Uri): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  // 1. Pick template (show all files in Templates/, not just .dwt)
  const tplDir = path.join(root, 'Templates');
  if (!fs.existsSync(tplDir)) {
    vscode.window.showErrorMessage('Templates/ folder not found in workspace.');
    return;
  }

  const allTplFiles = fs.readdirSync(tplDir).filter(f => f.includes('.dwt'));
  if (allTplFiles.length === 0) {
    vscode.window.showErrorMessage('No template files found in Templates/');
    return;
  }

  const tplItems: vscode.QuickPickItem[] = allTplFiles.map(f => ({
    label:  f,
    detail: path.join(tplDir, f),
  }));

  const pickedTpl = await vscode.window.showQuickPick(tplItems, {
    placeHolder: 'Select a template to use for the new file',
  });
  if (!pickedTpl) return;

  const templatePath = pickedTpl.detail!;

  // 2. Determine default save folder (right-clicked folder or workspace root)
  const defaultFolder = folderUri?.fsPath ?? root;

  // 3. Suggest a default filename based on the template name
  const tplBase    = pickedTpl.label.replace(/\.dwt.*$/, '');
  const defaultUri = vscode.Uri.file(path.join(defaultFolder, `${tplBase}-new.php`));

  // 4. Show save dialog
  const saveUri = await vscode.window.showSaveDialog({
    defaultUri,
    filters: {
      'PHP files':  ['php'],
      'HTML files': ['html', 'htm'],
      'All files':  ['*'],
    },
    title: 'Save new file from DWT template',
  });
  if (!saveUri) return;

  // 5. Create the instance file
  try {
    createInstanceFromTemplate(templatePath, saveUri.fsPath, root);
    const doc = await vscode.workspace.openTextDocument(saveUri);
    await vscode.window.showTextDocument(doc);
    vscode.window.showInformationMessage(
      `DWT: Created ${path.basename(saveUri.fsPath)} from ${pickedTpl.label}`
    );
  } catch (e) {
    vscode.window.showErrorMessage(`DWT: Failed to create file — ${(e as Error).message}`);
  }
}

async function cmdOpenVisualEditor(context: vscode.ExtensionContext): Promise<void> {
  const root = workspaceRoot();
  if (!root) { vscode.window.showErrorMessage('No workspace folder open.'); return; }

  const editor = vscode.window.activeTextEditor;
  if (!editor) { vscode.window.showErrorMessage('No file is currently open.'); return; }

  openVisualEditor(context, editor.document, root);
}

async function cmdToggleLock(): Promise<void> {
  const config = vscode.workspace.getConfiguration();
  const current = config.get<boolean>('dwt.lock.enabled', true);
  const next = !current;

  const hasWorkspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
  const target = hasWorkspace
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;

  await config.update('dwt.lock.enabled', next, target);

  vscode.window.showInformationMessage(`DWT lock ${next ? 'enabled' : 'disabled'}.`);
}
