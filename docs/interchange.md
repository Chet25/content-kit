# Browser interchange and rendering

The desk includes the Editor.js data bridge. Standalone renderer and bridge downloads contain plain scripts and require no editor runtime.

## Editor.js JSON

Open a JSON file with an Editor.js 2.x blocks envelope or load web/bridge.js in your own browser app. The Editor.js download preserves mapped block data only. Keep the native bundle for title edits, local media and source history.

    const {document: article, issues} = ContentBridge.fromEditorJS(source, 'Workshop')
    const result = ContentBridge.toEditorJS(article)
    if (result.output === null) console.table(result.issues)

Shape references checked for this preview include [Editor.js 2.31.7](https://editorjs.io/saving-data/), paragraph 2.11.10, [header 2.8.9](https://github.com/editor-js/header), [list 2.0.9](https://github.com/editor-js/list), [table 2.4.6](https://github.com/editor-js/table) and [image 2.10.3](https://github.com/editor-js/image). Synthetic data tests exercise the format. No upstream plugin binaries were run.

- Try fixtures/tools.json in the desk. The bridge recognizes quote with text, caption and left or center alignment, code with literal code text, and flat checklist items with text and a boolean checked value. These map to custom.quote, custom.code and custom.checklist with dataVersion 1. Nested checklist-style lists remain locked. Hosts using an older adapter need the matching projection before accepting these blocks.
- Editable features include paragraphs, headers, simple nested numbered or bullet lists, rectangular tables, dividers, basic marks, line breaks and supported links. Legacy string list items work too.
- Unknown tools, remote images, unsupported markup and complex list metadata become locked blocks with original data available for export. Remote media is never fetched.
- Re-export preserves original fields and settings in untouched blocks. Merged cells, native media and unknown native blocks stop incompatible export. Correct the source or use a native bundle.
- The imported originals remain in private metadata. Treat exported tool JSON as untrusted on the receiving site. Never directly render markup or opaque payloads.

## Standalone display

Load web/renderer.js. The render method returns an article element. The host supplies trusted custom functions and resolves allowed media URLs.

    document.querySelector('main').append(ContentRenderer.render(article, {
      resolveAsset: asset => '/approved-media/' + encodeURIComponent(asset.id),
      tools: {
        'custom.venue': data => document.createTextNode(data.name)
      }
    }))

Use the approved Laravel media endpoint on the authenticated origin for the Laravel projection. Unrecognized tools produce placeholders. The renderer omits opaque payloads and private metadata.
