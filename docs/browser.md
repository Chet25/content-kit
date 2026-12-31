# Document desk preview

Extract the archive and open desk.html in a current Chromium browser. No login, local server, Python, model or network connection is required. The initial article is a disposable sample. Changes stay in memory until you save a file.

- **Open file** accepts an article bundle or JSON. The Word edition also accepts DOCX. Use one original first. Imported JSON alone cannot recover missing image bytes.
- Select text to see the floating toolbar. Format it, follow the type dropdown to convert a paragraph or heading, or use Ctrl/Cmd+K for a link. Enter splits a paragraph, Shift+Enter adds a line break and Backspace at the start joins adjacent text blocks. Tab advances through table cells and adds a row at the end of a simple table.
- Select **+** beside a block, or press **/** in an empty paragraph. Filter the block types and press Enter. Use the six-dot handle to drag blocks or click it for block actions. Delete asks for confirmation. On touch screens use Move up and Move down. Preview disables editing and history changes.
- The **+** menu inserts a quotation with an optional attribution, literal code, a checklist or a divider. Select Add item to extend a checklist. Checkboxes are disabled in Preview. Code stays literal even when it contains HTML.
- **+ then Image** accepts a locally decodable PNG, JPEG, WebP or GIF up to 4 MiB. Add alternative text and a caption. The complete article must fit the target site's upload limit. Keep the native ZIP for media. Editor.js JSON export stops if local images would be lost.
- **Download ZIP** downloads document.json plus media in one ZIP. This is the file for review. **More (...) > Download JSON** downloads the data only. Keep both downloads private. The host adapter accepts only the ZIP.
- **More (...) > Choose DOCX files** converts independent originals in sequence. Save batch ZIP, extract the outer file and read report.json. Each success has an individual ZIP. Duplicates reference the first ZIP. A batch does not save edits made in the open article.
- Batch limits are 100 inputs, 50 MB total compressed input and 100 MB of generated article ZIPs. Each input has a 128 MB expanded cap and 25 MB per entry. Parsing runs on the main thread. Split large jobs or use the Python converter.

## Fidelity

The browser parser handles common paragraphs, inline formatting, links, headings, Quote and Intense Quote paragraphs, images and simple merged tables. It is a preview. Numbered lists and unfamiliar drawing structures can be read-only. Inherited styles, complex fields, comments, revisions, header text, hidden text and embedded media in opaque blocks can be incomplete. Use the Python edition for complex originals. Always keep the source and review flags. Neither importer guarantees lossless conversion. Do not publish sensitive files or assume metadata was removed.

The Editor.js JSON button under More (...) exports supported Editor.js-compatible blocks. See [interchange limits](interchange.md). In an editable block, use Ctrl or Cmd with Enter to add text, Alt with Up or Down to reorder, and Ctrl or Cmd with Z or Shift+Z to undo or redo.

The editor preserves serialized unknown blocks in imported JSON without executing them. Its history retains up to 60 snapshots in memory. It restores simple text caret offsets. Multi-block selection, a full clipboard bridge and execution of Editor.js plugins are outside this preview. Only Chromium has automated checks so far.

## Application integration

The multi-file version in web/ loads scripts in order. Trusted host code may use window.ContentDesk.getDocument() for a deep copy, openJSON(document) for an unmodified desk, and register(type, tool) for a custom renderer. New registrations must use custom.* and return a DOM Node. A renderer receives a data copy plus readOnly and commit(nextData). A validator returns a boolean. Example for examples/document.json:

```js
window.ContentDesk.register('custom.venue', {
  label: 'Venue',
  create: () => ({ name: 'New venue' }),
  toText: data => data.name,
  validate: data => typeof data.name === 'string',
  render(data) {
    const place = document.createElement('strong')
    place.textContent = data.name
    return place
  }
})
```

Supply a synchronous create() factory to appear in the plus and slash menus. Omit create for display-only registrations. Use the full custom type in exclude. For an editable example and HTML storage, see docs/embed.md in editor-word.

The Laravel preview supports the built-in divider only among custom tools. Additional tools need matching host validation and rendering.
