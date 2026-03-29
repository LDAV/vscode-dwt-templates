# DWT Templates

A Visual Studio Code extension that brings **Dreamweaver-style template management** into a modern workflow. Keep master `.dwt` template files in sync with all their instance files, preserving per-file editable regions automatically.

---

## How it works

Templates are standard HTML/PHP files stored in a `Templates/` folder, containing named editable regions:

```html
<!-- TemplateBeginEditable name="Testo" -->
<h1>Default content</h1>
<!-- TemplateEndEditable -->
```

Instance files reference the template and store their own content inside matching regions:

```html
<!-- InstanceBegin template="/Templates/myTemplate.dwt" codeOutsideHTMLIsLocked="false" -->
  ...
  <!-- InstanceBeginEditable name="Testo" -->
  <h1>My custom content</h1>
  <!-- InstanceEndEditable -->
  ...
<!-- InstanceEnd -->
```

When you update a template, the extension rebuilds every instance file — replacing non-editable content with the fresh template while preserving everything inside editable regions.

---

## Requirements

- A `Templates/` folder at the root of your workspace containing at least one `.dwt` file.
- Instance files (`.php`, `.html`, `.htm`) anywhere in the workspace (excluding `Templates/`, `node_modules/`, `.git/`, `out/`).

The extension activates automatically when these conditions are met.

---

## Installation

### From VSIX (local install)

```bash
npm install
npm run compile
npx vsce package
code --install-extension dwt-templates-0.1.0.vsix
```

### Development mode

Press **F5** to launch an Extension Development Host window with the extension active.

---

## Commands

All commands are available via the Command Palette (**Cmd+Shift+P** / **Ctrl+Shift+P**) by typing `DWT`.

### `DWT: Update All Templates`

Scans every `.dwt` file in `Templates/` and syncs all matching instance files across the workspace.

### `DWT: Update Current File from Template`

Syncs the currently open file against the template declared in its `InstanceBegin` comment. Also available by right-clicking inside the editor.

### `DWT: Update Specific Template…`

Shows a QuickPick list of all `.dwt` templates. Syncs only the instance files that reference the chosen template.

### `DWT: Change Template…`

Re-applies a different template to the currently open file:

- Regions whose names **match** in the new template → content preserved.
- Regions in the new template with **no match** in the current file → template default content used.
- Regions in the current file with **no match** in the new template → kept verbatim (with markers), so switching back to the original template restores the content.

Also available by right-clicking inside the editor.

### `DWT: New File from Template…`

Creates a new instance file from a template:

1. Choose a template from the QuickPick list (includes all files in `Templates/` with `.dwt` in the name).
2. Pick a location and filename via the save dialog.
3. The new file is created with all editable regions pre-filled with the template's default content, then opened in the editor.

Also available by right-clicking a folder in the Explorer.

---

## Region behaviour reference

| Region in instance file | Region in template | Result |
|---|---|---|
| Yes | Yes (same name) | Instance content preserved |
| No | Yes | Template default content used |
| Yes | No | Left unchanged (kept with markers) |

---

## Output

All operations write to the **DWT Templates** output channel.
Open it via **View → Output**, then select *DWT Templates* from the dropdown.

```
── DWT update ──────────────────────────────
  updated   pages/admin/users.php
  updated   pages/admin/settings.php
  → 2 updated, 5 unchanged, 0 errors
```

---

## Template format reference

### Template file (`.dwt`)

```html
<!doctype html>
<html lang="en">
<head>
  <!-- TemplateBeginEditable name="doctitle" -->
  <title>Page Title</title>
  <!-- TemplateEndEditable -->
</head>
<body>
  <nav><!-- shared navigation, not editable --></nav>

  <!-- TemplateBeginEditable name="Testo" -->
  <p>Default body content.</p>
  <!-- TemplateEndEditable -->

  <footer><!-- shared footer, not editable --></footer>
</body>
</html>
```

### Instance file

```html
<!doctype html>
<html lang="en"><!-- InstanceBegin template="/Templates/myTemplate.dwt" codeOutsideHTMLIsLocked="false" -->
<head>
  <!-- InstanceBeginEditable name="doctitle" -->
  <title>My Page</title>
  <!-- InstanceEndEditable -->
</head>
<body>
  <nav><!-- shared navigation, not editable --></nav>

  <!-- InstanceBeginEditable name="Testo" -->
  <p>My custom content.</p>
  <!-- InstanceEndEditable -->

  <footer><!-- shared footer, not editable --></footer>
</body>
<!-- InstanceEnd --></html>
```

### PHP preamble support

PHP code placed before `<!doctype html>` is automatically preserved through template updates:

```php
<?php require_once 'auth.php'; ?>
<!doctype html>
...
```

---

## License

MIT
