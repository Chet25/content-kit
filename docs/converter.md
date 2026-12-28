# Local Word converter

Requires Python 3.10+ with the standard library, local storage supporting hard links and a writable output folder. No pip install, application login, service credentials or external network needed.

    python kit/import_docx.py fixtures --out articles
    python kit/import_docx.py "My article.docx" --out reviewed
    python kit/import_docx.py incoming --out articles > receipts.jsonl

Folder inputs process top-level DOCX files in sorted order. Word lock files are ignored. Put receipts outside the input directory. Exit 0 means success or skips, 1 means at least one failed input, 2 means invalid usage or folders. Each JSON line includes index, file and state. File names can themselves be sensitive.

Word Quote and Intense Quote paragraphs map to custom.quote version 1. Table cells retain inline text and marks without a separate quote block. Review alignment after import. Use a fresh output directory when changing converter versions to avoid conflicts with earlier projections.

A successful archive is named by source SHA-256 and contains document.json plus assets. Identical bytes within a run skip after the first success. Across runs, an identical archive is skipped. An existing output with different bytes, including a changed filename or converter version, gives OUTPUT_CONFLICT. Use another output directory. Never overwrite reviewed files. This local converter has no remote queue, retry service or semantic deduplication.

Each file runs in a separate Python process with a 60-second timeout. The preview accepts 100 MB compressed, 500 MB declared expanded size, 10,000 entries and 25 MB per image. These bounds do not cap process RSS. Use trusted files and dedicated resources. Readers do not run macros or fetch external references.

The converter retains author fields, filename, cached fields, image bytes and private opaque XML. It can preserve viewer-visible content while losing layout or inline formatting. Hidden text, revision views and alternate content require manual comparison. Referenced external parts may be missing. The original DOCX is not embedded. Keep it. Mixed lists, unusual table merges and custom Word styles need review. Rich unsupported structures can be read-only. The Laravel adapter refuses unsupported blocks rather than rendering raw XML. Resolve the source or request host tool support.

Review document.json under meta.ingest.warnings for details. For display use the browser desk. For a fresh conversion after an input error, correct the source and run it again. Removing the tool does not remove the private output directory.
