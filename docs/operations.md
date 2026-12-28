# Publisher decision guide

For the full publisher handoff extract publisher-kit.zip and keep its directory structure. For a smaller browser-only handoff use posting.zip. Both include the same skill and desk. Only the full handoff includes the Python scripts. A browser-only publisher can open desk.html directly. To test offline, import fixtures/image-inline.docx, save the bundle and reopen it. Confirm the image is present. No website is contacted.

The release candidate offers offline conversion and optional Laravel upload. Hosts can enable the database queue and self-hosted device pairing. See queue.md and device.md. Start locally with desk.html, or web/index.html in the source tree. A host must enable an upload path before anyone can post.

1. Confirm the target domain, content type and number of files. Choose a single sample for the first run.
2. If the agent can operate the signed-in website, open the import form and attach the original file. If a supported app already has a delegated grant, upload via its connector. If neither is available, give the user the site's import link and use the browser directly.
3. Without a compatible site, use standalone conversion to download JSON plus assets when a converter is available. Ordinary chat alone cannot install software or authenticate a website. Never paste a token or the entire article into chat as a workaround.
4. Compare the sample against the source. Check title, links, tables, image order, alt text, custom fields and all warnings. Keep unresolved items private.
5. Import the remainder with the approved mapping. Report totals for succeeded, skipped, failed, cancelled and pending. Provide review links and exception IDs. Retry failed items only. Do not recreate successful drafts.
6. Submit for human review only when authorized. Never approve or publish using the writer role.

## Failures and recovery

| Symptom | Next action |
|---|---|
| Only a skill ZIP is available | Read its capability list. A skill can guide a host it cannot replace. Ask for the configured site URL |
| No Python | Use a site that accepts originals or a browser parser. No installation needed on the publisher's device |
| Site cannot accept DOCX | Convert locally if an active client supports it. Otherwise contact the developer |
| Login expired | Sign back into the same workspace and look up job ID before retry |
| Missing component | Check registry release and required closure. Retrieve the matching full profile from the approved release source, or select a smaller profile with consent |
| Unknown major version or missing integrity information | Stop setup and report the exact component and expected version |
| Draft count differs from file count | Reconcile skips, errors and pending jobs by original input index before retry |
| Upload interrupted | Resume from stored receipts using the same idempotency keys |
| Unsupported content | Retain originals and flag for human review. No silent omission or AI rewrite |
