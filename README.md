# LoaF / gptgif / pngspeak Media Lab

An MCP toolkit for packaging, inspecting and planning media workflows around three gptenv formats: [LoaF](https://github.com/gptenv/loaf), [gptgif](https://github.com/gptenv/gptgif), and [pngspeak](https://github.com/gptenv/pngspeak). It adds transcript/VTT helpers, creator-copy drafts, format comparisons, local command recipes, and public-site crawl planning.

The service provides free, bounded, stateless LoaF tools for inputs up to 256 KiB, plus separate image privacy endpoints capped at 2 MiB per file and 4 MiB per batch. Requests are processed in memory and not intentionally retained. It also provides a metadata privacy pack for JPEG, PNG, and WebP: one free sample image up to 65,536 bytes, free report-only batch previews (up to 20 files / 4 MiB), and paid lossless batch output for $0.10 USDC on Base (up to 20 files / 4 MiB). Image data is not recompressed; files are handled in memory. It can capture a robots-allowed public HTML page or crawl up to eight linked pages on the same origin and package the HTML plus a crawl manifest into a LoaF archive. A separate on-demand media workflow inventories page images, audio, and video, then archives only assets explicitly selected by the user. Static image discovery includes responsive `srcset`/`data-srcset` variants and common lazy-load attributes; it does not execute scripts or discover runtime-only URLs. It checks robots.txt for each page and media host, follows same-host redirects only, accepts up to 8 selected files (128 KB each, 180 KB total), and writes a per-file SHA-256 manifest. No cookies or page scripts are used. Crawls cap aggregate HTML at 180,000 bytes and do not fetch linked assets. It does not perform video transcoding. Outputs should be verified by comparing SHA-256 hashes.

## Verified visual media capsules

`build_verified_media_capsule` and `POST /v1/media-capsule` turn several handoff steps into one verified operation. Supply 1–99 files whose combined bytes plus the generated manifest fit the 256 KiB LoaF limit, choose `pngspeak` or `gptgif`, and receive a LoaF archive with a generated `capsule/manifest.json`, per-file SHA-256 values, and indexed visual shards. Before returning, the service decodes the LoaF and checks every source file hash, then decodes all visual shards and verifies the complete recovered LoaF. The free operation is stateless and keeps file bytes in memory. Keep PNGSpeak/GIF carriers unchanged; image optimization or other transformations can break exact decoding. gptgif's 8 KiB per-shard byte ceiling means large archives should use PNGSpeak or be reduced with `select_loaf_files` first.


## Screenshot visual diffs

`preview_screenshot_visual_diff` and `POST /v1/visual-diff-preview` compare two caller-supplied PNG screenshots entirely in memory. The free preview accepts up to 64 KiB combined and 1 megapixel; the paid `POST /v1/visual-diff` report costs US$0.10 in USDC on Base and accepts up to 160 KiB combined and 4 megapixels. The report includes changed-pixel percentage, a largest-change rectangle, a 32×32-pixel tile map, and SHA-256 values for both screenshots. The paid result also contains the original PNG files and JSON report in a checksummed LoaF archive plus a compact gptgif summary. Only non-interlaced 8-bit RGB/RGBA PNGs with matching dimensions are supported. A pixel counts as changed when any RGBA channel differs beyond the selected threshold. The tool does not decide whether a change is meaningful, render pages, retain images, or monitor URLs over time. This complements `web-release-diff`, which compares public HTML declarations and does not render browser screenshots. `POST /v1/visual-diff-stripe-checkout` offers an optional US$0.10 Stripe Checkout; the paid result remains unavailable until the signed webhook confirms payment. Stripe credentials and receipt KV must be configured by the operator.

## Combined website launch evidence

`preview_web_launch_audit` and `POST /v1/web/launch-preview` combine a robots-aware static release comparison with after-release Open Graph/X card metadata checks and media-caption markup indicators. Supply `beforeUrl` and `afterUrl`; optional paired PNG screenshots add a deterministic pixel diff. The report does not execute page scripts, fetch linked media, judge whether changes are defects, or predict search/social ranking. The paid `POST /v1/web/launch-audit` packages the two captured HTML pages, combined JSON report, and optional screenshots in a SHA-256-verified LoaF archive carried through PNGSpeak shards and a compact gptgif summary for US$0.25 in USDC on Base. The Stripe alternative is `POST /v1/web/launch-stripe-checkout` at US$0.25; report access is withheld until the signed Stripe webhook confirms payment. Page HTML is capped at 32 KiB each for this workflow, and the LoaF bundle's overall 256 KiB limit still applies.

## Timecoded paper edit kits

Use `preview_timecoded_paper_edit` for a free single-file SRT/WebVTT preview (up to 64 KiB). It produces readable dialogue with source timecodes and WebVTT voice labels when supplied. The paid `POST /v1/paper-edit-kit` endpoint costs US$0.10 USDC on Base and accepts up to 12 caption files (64 KiB each, 128 KiB total), up to 5,000 cues, and 100 manually selected source ranges. Its LoaF bundle contains a searchable local HTML transcript reviewer, timecoded cue and paragraph Markdown/CSV exports, transcript and selection CSVs, a JSON manifest, and the original caption files. Source selections remain proposals for an editor; the service does not transcribe, inspect, or cut video. Check the generated LoaF size and verify selected ranges against the source media.

## Caption library search

Use `search_caption_library_preview` for a free, one-file SRT/WebVTT literal phrase search (up to 64 KiB). Results include the source filename, exact cue timecodes and neighboring cue context. The paid `POST /v1/caption-search-kit` endpoint costs US$0.10 USDC on Base and searches up to 12 caption files, 5,000 cues and 50 phrases. It packages timecoded matches as CSV, Markdown and JSON plus the original captions in a checksummed LoaF archive. Optional `sourceAssets` entries record source filename, caller-provided media SHA-256, size, duration and frame rate in a sidecar manifest; the service does not upload or verify the media itself. Matching is a case-insensitive substring search; this does not transcribe or fetch media.

## Caption batch QA

The free `preview_caption_batch` MCP tool and `/v1/caption-batch-preview` route check one SRT or WebVTT file up to 64 KiB. They report cue counts, per-file duration, timestamp errors, overlaps, empty cues, a reading-rate heuristic, and caller-supplied glossary counts. Optional exact text replacements affect cue text only. The paid `POST /v1/caption-batch` endpoint accepts up to 20 files (128 KiB each, 256 KiB total), performs the same analysis and returns a LoaF bundle with the output captions for US$0.10 in USDC on Base using x402. No spelling dictionary or language model is used; review heuristic flags and output in your subtitle editor.

A [Browsertrix feature request](https://github.com/webrecorder/browsertrix/issues/3438) asked about capturing all resources from responsive `srcset` variants; this release adds static responsive and lazy-load image URL discovery to the Media Lab capture flow. It does not handle script-generated URLs.

A [Subtitle Edit feature request](https://github.com/SubtitleEdit/subtitleedit/issues/9813) asked for multi-file find/replace, aggregate duration, spell/term checking and QA. That issue later went stale and closed, so it is an observed request rather than market validation.

## Web release diff packs

Use the free `preview_web_release_diff` MCP tool or `POST /v1/web/release-diff-preview` to compare two public HTML releases. It reports title and description changes plus added, removed, and unchanged headings, links, image URLs, and declared audio/video/caption URLs. Each capture checks `robots.txt`, permits only same-origin redirects, and caps each source page at 64 KB. It does not render JavaScript or fetch linked assets.

The paid `POST /v1/web/release-diff` endpoint costs US$0.10 in USDC on Base using x402. It packages both captured HTML pages and the structured report into a checksummed LoaF archive, splits that archive into PNGSpeak visual shards, and creates a compact gptgif change-count summary. Keep the exact PNGSpeak and GIF outputs unchanged for recovery. This is a source capture and declared-asset comparison, not proof of what a browser rendered or that a linked file's bytes changed.

Use `POST /v1/web/share-card-preview` for a free, robots-aware single-page check of Open Graph and X/Twitter card declarations, canonical URL consistency, and missing tags. The paid `POST /v1/web/share-card-audit` endpoint costs US$0.10 in USDC on Base and audits up to eight pages into a LoaF report with captured source HTML and PNGSpeak shards. It checks static markup only: card images are not fetched, scripts are not executed, and platform rendering is not predicted. A successful check means declarations are present, not that every social client will display them identically.

## Toolset

- `inspect_loaf`: verify a LoaF one-line header and checksum.
- `encode_loaf_bundle`: package up to 100 files (256 KiB total) with validated relative paths into one LoaF archive.
- `decode_loaf`: verify a LoaF checksum and USTAR entries, then return a file manifest and gzip-tar payload; it never extracts paths.
- `select_loaf_files`: verify a LoaF and create a new checksummed subset from exact paths and/or directory prefixes, preserving safe paths and per-file hashes. Use the smaller archive for caption indexing or PNGSpeak/gptgif visual carriers.
- `encode_loaf_visual`, `decode_loaf_visual`: carry an intact, verified LoaF text archive inside PNGSpeak or exact gptgif output, then recover and revalidate it.
- `encode_loaf_visual_shards`, `decode_loaf_visual_shards`: split a verified LoaF archive across up to 8 indexed PNGSpeak or gptgif files and reassemble them in any order. Each shard and the complete LoaF are checksum-verified. Each PNGSpeak shard carries about 250 KiB; each gptgif shard about 7.6 KiB.
- `audit_release_handoff`: compare sender and received manifests, run bounded caption QA, and return a verified visual LoaF audit capsule.
- `build_verified_media_capsule`: package caller-supplied files with a generated integrity manifest, create a LoaF archive, make PNGSpeak/gptgif carriers, and verify both archive and visual-carrier round trips before returning.
- `inspect_media_file`: report size, format guess and SHA-256 for a base64 file.
- `preview_image_privacy_pack`, `POST /v1/media-privacy-preview`: report removable JPEG APP1/APP13/COM, PNG EXIF/text/time, and WebP EXIF/XMP metadata for up to 20 images (2 MiB each, 4 MiB total) with before/after SHA-256. Preview output contains no image payload.
- `clean_image_privacy_sample`: free lossless sample for one supported image up to 65,536 bytes.
- `POST /v1/media-privacy-pack`: x402 paid batch cleaning for up to 20 JPEG, PNG, or WebP files, 2 MiB each and 4 MiB total, for US$0.10 in USDC on Base. Returns sanitized file bytes, metadata removal report, new SHA-256 values, and a LoaF bundle when the cleaned total is within the 256 KiB LoaF limit.
- `encode_pngspeak`, `decode_pngspeak`: encode/decode PNGSpeak-compatible RGBA PNGs.
- `encode_gptgif`: render up to 8 KiB as a 640×480 hex-glyph GIF matching the reference encoder's pixel output; pair with `decode_gptgif` for exact recovery of unchanged output.
- `decode_gptgif`: recover bytes from untouched 640×480 reference-compatible GIFs using strict per-pixel glyph matches. Resized, recolored, or recompressed frames are rejected rather than guessed; supports up to 8 KiB of source data.
- `encode_loaf`: make a LoaF single-file archive using a sanitized basename.
- `plan_gptgif`: estimate frame count, duration and raw raster work from input size.
- `inspect_pngspeak_risk`: estimate raw RGBA capacity and report round-trip risk.
- `choose_container`, `compare_format_costs`: select or compare formats.
- `plan_media_transfer`: compare ordinary binary transfer with estimated LoaF, PNGSpeak and gptgif size/dimension costs. It uses only input byte counts and a caller-supplied compression estimate; it never uploads or stores files.
- `compare_media_handoffs`: compare metadata manifests for missing, extra, modified and duplicate-content files, and identify exact-hash files that uniquely moved or were renamed. Ambiguous duplicate matches are surfaced for manual review. Only file paths, sizes and hashes are sent to the hosted Worker.
- `plan_nle_project_root_remap`: produce a bounded path-only plan for explicit FCPXML or Premiere interchange root changes. Paths are sent to the Worker; do not use for sensitive paths.
- `build_nle_relink_loaf_capsule`: put a path-remap plan (no project XML or media bytes) in LoaF, encode PNGSpeak or gptgif shards, and verify the full visual round trip. Path strings are sent to the Worker; gptgif capacity is lower.
- `make_local_recipe`, `plan_media_bundle`: produce local encode, decode, verify, and packaging commands/manifests.
- `rank_transcript_moments`, `parse_vtt`, `build_creator_pack`: transform supplied text and captions into clip hooks and draft copy.
- `plan_public_site_crawl`: create a robots-aware public crawl plan. It does not evade bot protections.
- `capture_public_page_to_loaf`: check robots.txt, fetch one bounded public HTML page, extract metadata and linked asset URLs, and bundle the page and manifest into LoaF. It does not download linked assets or render JavaScript.
- `crawl_public_site_to_loaf`: sequentially crawl up to 8 linked pages at depth 0–2 on the starting origin, checking robots.txt for every page and bundling HTML plus a crawl manifest into LoaF. Aggregate HTML is capped at 180,000 bytes; off-origin links, private pages, and cross-origin redirects are not followed.
- `index_loaf_captions`, `POST /v1/files/loaf/captions`: verify a LoaF archive, parse included WebVTT tracks into timed cues and transcript text, and retain each track hash.
- `select_loaf_files`, `POST /v1/files/loaf/select`: verify an archive and package only requested exact relative paths and/or contents below selected directory prefixes into a new LoaF. Missing selectors and unsafe paths fail; no filesystem extraction occurs.
- `crawl_and_capture_selected_media_to_loaf` and `POST /v1/web/site-media-capture`: crawl a bounded same-origin site, select up to eight discovered image/audio/video/WebVTT assets across its pages, and bundle the captured HTML, selected bytes, and hashes into one LoaF. Asset caps and per-host robots checks still apply.
- `inspect_public_media`, `capture_selected_media_to_loaf`: list public image/audio/video/WebVTT caption track URLs from a robots-allowed page, then archive 1–8 explicitly selected URLs into a LoaF with exact file hashes. The page is fetched again before capture; each media host and path is checked against robots.txt, each file is capped at 128,000 bytes, and total media at 180,000 bytes. Only URLs found in the page are eligible; cross-origin redirects are rejected.

## Format limits

- LoaF is a SHA-256 label over ASCII hex that represents a gzipped tar archive. The Worker verifies and decodes safe regular-file USTAR entries in memory, supports up to 100 files and 256 KiB total, and can return the original gzip-tar for local extraction. It rejects links and special tar entries and never writes paths.
- gptgif renders hexadecimal glyphs into animated GIF frames. The strict decoder recovers unchanged reference-compatible output exactly and returns a SHA-256 digest; the upstream KMeans-based decoder is approximate, and transformations such as resizing or recompression can make exact recovery fail.
- The strict gptgif decoder accepts GIF files up to 1,800,000 bytes and returns at most 8 KiB of recovered source data. Its third-party parser dependencies and MIT notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- pngspeak writes arbitrary bytes into RGBA PNG pixel values and records the original byte length in an iTXt chunk. The Worker encoder output decodes in the reference decoder. Resizing, image recompression, metadata removal, or unsupported PNG filters can break recovery; compare output hashes before relying on it.

## MCP

The REST file endpoints accept JSON with `dataBase64`, LoaF text, or a file list; see `/openapi.json` and `/v1/file-limits` for routes and caps. The gptgif encoder matches reference frames. `decode_gptgif` strictly recovers unchanged reference-compatible output and rejects modified glyphs; the upstream generic decoder uses KMeans and cannot guarantee exact recovery. The LoaF visual-carrier tools verify the archive before encoding and again after decoding; shard sets also verify per-shard and bundle hashes. Keep originals because image transformations may break recovery.

Configure the hosted service after deployment:

```json
{"mcpServers":{"media-lab":{"type":"streamable-http","url":"https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/mcp"}}}
```

Free preview tools are available without payment. Full `/v1/media-audit` transfer report requires 0.05 USDC on Base using x402. Stripe Checkout is available for the same US$0.05 report when `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the `PAYMENT_RECEIPTS` KV binding are configured. `POST /v1/stripe-checkout` accepts the transfer-report options (`inputBytes`, `gzipRatio`, dimensions, format and container hints), creates a report-specific Checkout Session and returns a private `orderId` and report URL. The report is withheld until a signed Stripe webhook confirms the exact USD amount, product, and paid status. `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed` are handled; a delayed webhook leaves the report URL at HTTP 202 until confirmation. Pending orders and report receipts expire after three days. No uploaded media is needed or retained for this report. Stripe remains unavailable until the operator adds its secrets and webhook endpoint.

Configure the Stripe webhook URL as `https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/v1/stripe-webhook` and subscribe to the three Checkout events above. Store `STRIPE_SECRET_KEY` and the endpoint-specific `STRIPE_WEBHOOK_SECRET` as Worker secrets. Keep the KV receipt namespace binding configured by `wrangler.jsonc`; never put Stripe secrets in source control. `/v1/stripe-report?order_id=...` releases only a paid report recorded by the verified webhook. The browser success redirect does not itself grant access.

## Development

### Preflight an editor project

Open [Project dependency preflight](https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/project-audit) with an FCPXML or Premiere XML interchange project and a candidate delivery folder, or select individual media files. It checks direct references, suggests unique basename matches, and flags ambiguous or missing items locally. For a drive or mount change with the same folder structure, enter the old and new absolute roots to download a remapped project copy and path-change report. The source XML stays in your browser and remains untouched; verify the copy in the target editor. The MCP `build_nle_relink_loaf_capsule` packages a path-only plan into LoaF and a round-trip-verified PNGSpeak or gptgif carrier; it never includes project XML or media bytes. The `plan_nle_project_root_remap` MCP tool returns a path-only plan for automation, but sends those paths to this Worker. Recent editor discussions describe offline-media and proxy relinking problems ([mass offline media after an OS change](https://www.reddit.com/r/premiere/comments/1r25j8h/media_offline_after_os_change/), [multi-editor proxy relinking](https://www.reddit.com/r/premiere/comments/1vtmqpt/using_productions_multiple_editors_cutting_from/)). These posts are demand signals, not market-size or sales evidence. Existing tools such as [PlumePack](https://aescripts.com/plumepack/) cover media collection; this feature handles explicit root changes in interchange XML and does not collect media, verify file contents, or promise that a relinked project opens.

### Verify a media handoff in the browser

Open [the browser folder verifier](https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/handoff-verifier), choose the sender JSON manifest and received folder, then export a JSON or CSV comparison report. The page hashes files in the browser and does not send file bytes or hashes to the Worker. It loads each file into browser memory to hash it, with limits of 64 MiB per file and 512 MiB per folder; use the streaming CLI below for larger projects. A matching result confirms exact bytes against the selected manifest; it does not authenticate the manifest author or approve delivery.

### Verify a large media handoff locally

The CLI streams each file into SHA-256 and never uploads file contents. Keep the manifest beside the project or send it separately with the delivery:

```sh
npm ci
npm run handoff -- create --root /path/to/project --manifest /path/to/project-handoff.json --exclude .git
npm run handoff -- verify --root /path/to/returned-project --manifest /path/to/project-handoff.json --exclude .git
```

The create command skips symbolic links and reports them. Verify exits with code `2` when it finds missing, extra or changed files. When a path changes, the report includes an `exactContentMoves` suggestion only if a unique unmatched SHA-256 and file size agree on both sides. Duplicate matches are listed under `ambiguousContentMoves`; size conflicts for a shared hash appear under `inconsistentContentMatches`. Both need manual review; suggestions do not establish media identity. Add `--exclude PATH` for each cache or folder that should not be included. Use the local CLI for private filenames and hashes; the hosted MCP comparison transmits manifest metadata.

```sh
npm ci
npm test
npm run build
npm run dev
```

## MIT License

MIT. See [LICENSE](LICENSE).

## Visual sequence review packs

The free `preview_media_review_pack` MCP tool and `POST /v1/media-review-pack-preview` route accept up to 3 PNG, JPEG, WebP, or GIF frames totaling 64 KiB. Supply a timestamp for each frame and optionally one SRT or WebVTT file. The checks report image format and dimensions, identical-byte duplicates, numeric filename gaps, and active caption cues at each supplied time. They do not assess visual quality or verify timestamps against a source video.

The paid `POST /v1/media-review-pack` endpoint returns the supplied original frames and captions, a JSON report, and an HTML review gallery in a checksummed LoaF archive for US$0.10 USDC on Base. It accepts up to 24 frames (96 KiB each, 160 KiB total) and one caption file up to 32 KiB. Extract the archive locally and open `review/index.html` to review images with timestamps and matching captions. Generated files count toward LoaF's 256 KiB limit, so some otherwise-valid inputs may still be too large to package.

### Public site caption coverage

`preview_media_caption_coverage` and `POST /v1/web/media-caption-preview` provide a free one-page review. The paid `POST /v1/web/media-caption-audit` crawls up to 8 same-origin pages (US$0.10 USDC on Base) and returns a LoaF bundle containing captured HTML and a JSON report. It inventories markup declarations for audio/video sources, caption and subtitle tracks, controls, video posters, and accessible-name attributes. It never downloads or plays embedded media. Findings are static markup indicators, not a WCAG conformance assessment or a judgment of caption accuracy. Each page is checked against robots.txt and HTML captures remain bounded by the existing crawl limits.

A [video animator requested a separate post-render visual QA pass](https://github.com/JohnHeibel/ClaudeAnimationBase/issues/9), and a [video editor requested timestamped contact sheets](https://github.com/storytold/filmcraft/issues/4136). These are workflow signals, not proof of market size or sales. This pack organizes deterministic checks and review materials; it does not detect visual defects.

## Support this project

If these tools save you time or help your media workflow, you can support ongoing maintenance through [GitHub Sponsors for gptenv](https://github.com/sponsors/gptenv) or [Jeremy Carter](https://github.com/sponsors/defcron). For usage-based paid endpoints, see the pricing and payment details in the sections above.

## Integrated release handoff audit

`audit_release_handoff` and `POST /v1/release-handoff-audit` combine sender/receiver manifest comparison with supplied SRT/WebVTT quality checks. The report records manifest digests, per-caption hashes, missing/extra/changed media paths, exact-content move candidates, and caption timing heuristic flags, then packages the report and source captions into a checksummed LoaF archive and a round-trip-verified PNGSpeak or gptgif carrier. Large media stays with the sender and receiver; only manifests and optional caption text are submitted. This is free and stateless, limited to 10,000 manifest rows per side and 20 captions (128 KiB each, 256 KiB total under the caption batch validator). Hash agreement does not prove playback, editorial identity, or caption synchronization against the video.
