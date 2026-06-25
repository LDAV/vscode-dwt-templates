import * as vscode from 'vscode';

interface Span {
  start: number;
  end: number;
}

/**
 * Manages read-only-like locking for non-editable DWT areas.
 *
 * Lock policy:
 * - Only inside <html ...> ... </html>
 * - Editable areas are between InstanceBeginEditable / InstanceEndEditable markers
 * - Everything else inside <html>...</html> is locked
 * - Content before <html> and after </html> remains editable
 */
export class DwtRegionLockManager implements vscode.Disposable {
  private readonly previousText = new Map<string, string>();
  private externalUpdateDepth = 0;
  private readonly lockDecoration: vscode.TextEditorDecorationType;
  private readonly disposables: vscode.Disposable[] = [];

  constructor() {
    this.lockDecoration = vscode.window.createTextEditorDecorationType({
      backgroundColor: 'rgba(120, 120, 120, 0.14)',
      borderRadius: '2px',
    });

    this.disposables.push(
      vscode.workspace.onDidOpenTextDocument(doc => this.seedDocument(doc)),
      vscode.workspace.onDidCloseTextDocument(doc => this.cleanupDocument(doc)),
      vscode.workspace.onDidChangeTextDocument(e => this.handleDocumentChange(e)),
      vscode.window.onDidChangeActiveTextEditor(() => this.refreshAllVisibleEditors()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.refreshAllVisibleEditors()),
      vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('dwt.lock.enabled')) {
          this.refreshAllVisibleEditors();
        }
      }),
    );

    for (const doc of vscode.workspace.textDocuments) {
      this.seedDocument(doc);
    }
    this.refreshAllVisibleEditors();
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.lockDecoration.dispose();
    this.previousText.clear();
    this.externalUpdateDepth = 0;
  }

  private seedDocument(doc: vscode.TextDocument): void {
    if (!this.isSupportedDocument(doc)) return;
    this.previousText.set(doc.uri.toString(), doc.getText());
  }

  private cleanupDocument(doc: vscode.TextDocument): void {
    const key = doc.uri.toString();
    this.previousText.delete(key);
  }

  private isSupportedDocument(doc: vscode.TextDocument): boolean {
    if (doc.isUntitled) return false;
    if (doc.uri.scheme !== 'file') return false;
    return ['php', 'html'].includes(doc.languageId);
  }

  private isDwtInstanceText(text: string): boolean {
    return /<!--\s*InstanceBeginEditable\s+name="[^"]+"\s*-->/.test(text);
  }

  private isLockEnabled(): boolean {
    return vscode.workspace.getConfiguration().get<boolean>('dwt.lock.enabled', true);
  }

  public beginExternalUpdate(): void {
    this.externalUpdateDepth++;
  }

  public endExternalUpdate(): void {
    if (this.externalUpdateDepth > 0) this.externalUpdateDepth--;
  }

  private refreshAllVisibleEditors(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.applyDecorations(editor);
    }
  }

  private applyDecorations(editor: vscode.TextEditor): void {
    const doc = editor.document;
    if (!this.isLockEnabled()) {
      editor.setDecorations(this.lockDecoration, []);
      return;
    }

    if (!this.isSupportedDocument(doc)) {
      editor.setDecorations(this.lockDecoration, []);
      return;
    }

    const text = doc.getText();
    if (!this.isDwtInstanceText(text)) {
      editor.setDecorations(this.lockDecoration, []);
      return;
    }

    const ranges = this.computeLockedRanges(text).map(span => {
      return new vscode.Range(doc.positionAt(span.start), doc.positionAt(span.end));
    });

    editor.setDecorations(this.lockDecoration, ranges);
  }

  private handleDocumentChange(e: vscode.TextDocumentChangeEvent): void {
    const doc = e.document;
    if (!this.isSupportedDocument(doc)) return;

    const key = doc.uri.toString();
    if (!this.isLockEnabled()) {
      this.previousText.set(key, doc.getText());
      this.refreshAllVisibleEditors();
      return;
    }

    if (this.externalUpdateDepth > 0) {
      this.previousText.set(key, doc.getText());
      this.refreshAllVisibleEditors();
      return;
    }

    let oldText = this.previousText.get(key);
    const newText = doc.getText();

    // Bootstrap safety: if state is missing, enforce lock using current text ranges.
    if (oldText === undefined) {
      const lockedNow = this.computeLockedRanges(newText);
      const illegalNow = e.contentChanges.some(change => this.intersectsLockedChange(change, lockedNow));
      if (illegalNow) {
        this.externalUpdateDepth++;
        void vscode.commands.executeCommand('undo').then(
          () => {
            this.externalUpdateDepth--;
            this.previousText.set(key, doc.getText());
            this.refreshAllVisibleEditors();
          },
          () => {
            this.externalUpdateDepth--;
            this.previousText.set(key, doc.getText());
            this.refreshAllVisibleEditors();
          }
        );
        return;
      } else {
        this.previousText.set(key, newText);
        this.refreshAllVisibleEditors();
        return;
      }
    }

    if (!this.isDwtInstanceText(oldText) && !this.isDwtInstanceText(newText)) {
      this.previousText.set(key, newText);
      this.refreshAllVisibleEditors();
      return;
    }

    const locked = this.computeLockedRanges(oldText);
    const illegal = e.contentChanges.some(change => this.intersectsLockedChange(change, locked));

    if (!illegal) {
      this.previousText.set(key, newText);
      this.refreshAllVisibleEditors();
      return;
    }

    void this.restorePreviousSnapshot(doc, oldText, key);

  }

  private async restorePreviousSnapshot(doc: vscode.TextDocument, oldText: string, key: string): Promise<void> {
    this.externalUpdateDepth++;

    try {
      const currentText = doc.getText();
      const fullRange = new vscode.Range(doc.positionAt(0), doc.positionAt(currentText.length));
      const edit = new vscode.WorkspaceEdit();
      edit.replace(doc.uri, fullRange, oldText);

      await vscode.workspace.applyEdit(edit);
    } finally {
      this.externalUpdateDepth--;
      this.previousText.set(key, oldText);
      this.refreshAllVisibleEditors();
    }
  }

  private intersectsLockedChange(change: vscode.TextDocumentContentChangeEvent, locked: Span[]): boolean {
    const changeStart = change.rangeOffset;
    const changeEnd = change.rangeOffset + change.rangeLength;

    // Pure insertion: check insertion point against lock spans.
    // A caret exactly on a span boundary belongs to the adjacent editable
    // region (the tail of the region before, or the head of the region after),
    // so only insertions strictly inside a locked span are illegal.
    if (changeStart === changeEnd) {
      return locked.some(span => changeStart > span.start && changeStart < span.end);
    }

    return locked.some(span => changeStart < span.end && changeEnd > span.start);
  }

  private computeLockedRanges(text: string): Span[] {
    const htmlOpen = /<html(?:\s[^>]*)?>/i.exec(text);
    const htmlClose = /<\/html>/i.exec(text);

    if (!htmlOpen || !htmlClose || htmlClose.index <= htmlOpen.index) return [];

    const htmlStart = htmlOpen.index;
    const htmlEnd = htmlClose.index + htmlClose[0].length;

    const editableSpans: Span[] = [];
    const re = /(<!--\s*InstanceBeginEditable\s+name="[^"]+"\s*-->)([\s\S]*?)(<!--\s*InstanceEndEditable\s*-->)/gi;
    let m: RegExpExecArray | null;

    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const end = m.index + m[1].length + m[2].length;

      if (end <= htmlStart || start >= htmlEnd) continue;

      editableSpans.push({
        start: Math.max(start, htmlStart),
        end: Math.min(end, htmlEnd),
      });
    }

    editableSpans.sort((a, b) => a.start - b.start);

    const merged: Span[] = [];
    for (const span of editableSpans) {
      const last = merged[merged.length - 1];
      if (!last || span.start > last.end) {
        merged.push({ ...span });
      } else {
        last.end = Math.max(last.end, span.end);
      }
    }

    const locked: Span[] = [];
    let cursor = htmlStart;

    for (const span of merged) {
      if (span.start > cursor) locked.push({ start: cursor, end: span.start });
      cursor = Math.max(cursor, span.end);
    }

    if (cursor < htmlEnd) locked.push({ start: cursor, end: htmlEnd });

    return locked.filter(span => span.end > span.start);
  }

}
