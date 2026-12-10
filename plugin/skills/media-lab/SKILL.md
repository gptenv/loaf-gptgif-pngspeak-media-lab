---
name: loaf-gptgif-pngspeak-media-lab
description: Use when packaging, checking, sharing or planning media workflows involving LoaF, gptgif, pngspeak, transcripts, captions or public websites.
---

# Media Lab guide

Use the MCP tools to inspect and plan a media operation:

- `build_verified_media_capsule` creates a LoaF archive from caller-supplied files, adds per-file SHA-256 metadata, encodes the archive into PNGSpeak or gptgif shards, and verifies both the source files and the full visual round trip before returning. Keep output carriers unchanged. The archive total, including the generated manifest, must fit the 256 KiB LoaF input limit; use PNGSpeak for larger visual transfers.

- `inspect_loaf` checks the one-line format and checksum. `encode_loaf_bundle` packages up to 100 files and 256 KiB total while preserving safe relative paths. `decode_loaf` verifies checksum and USTAR entries, returns file paths and hashes plus a gzip-tar payload, and never extracts paths. `select_loaf_files` verifies a LoaF, then creates a new checksummed LoaF from exact file paths and/or all files under selected directory prefixes; use it to make small subject-specific archives before encoding or sharding them as PNGSpeak/gptgif. `encode_loaf_visual` first verifies an archive, then carries its exact text in PNGSpeak or gptgif. `decode_loaf_visual` restores the text and verifies the LoaF checksum and USTAR structure again. `encode_loaf_visual_shards` splits larger archives into up to eight indexed PNGSpeak or gptgif images; `decode_loaf_visual_shards` accepts those images in any order, rejects missing, duplicate, mixed or altered shards, checks each chunk and the full bundle digest, then verifies LoaF structure.
- `plan_gptgif` estimates frames and raster work from source bytes using the reference grid.
- `inspect_pngspeak_risk` reports capacity and round-trip risks; the current reference code implements decoding for PNGSpeak output.
- `choose_container` and `compare_format_costs` compare these formats with native bytes.
- `inspect_media_file`, `encode_pngspeak`, `decode_pngspeak`, `decode_loaf`, `encode_gptgif`, `decode_gptgif`, `encode_loaf`, and `encode_loaf_bundle` process caller-supplied data in memory. `decode_gptgif` recovers bytes exactly only from unchanged reference-compatible 640×480 output; it checks glyph bitmaps and rejects modifications instead of guessing. The encoder/decoder supports up to 8 KiB of source bytes.
- `make_local_recipe` and `plan_media_bundle` produce commands/manifests to run locally.
- `parse_vtt`, `rank_transcript_moments`, and `build_creator_pack` work on text the user supplies. Clip rankings are heuristic, not audio analysis or performance prediction.
- `plan_public_site_crawl` creates a plan only. Follow robots.txt, site terms, rate limits, and bot controls; do not access private pages or circumvent restrictions.
- `capture_public_page_to_loaf` captures one public HTML page. `crawl_public_site_to_loaf` captures up to 8 linked pages sequentially at depth 0–2, checks robots.txt before every page, stays on the starting origin, and caps aggregate HTML at 180 KB. It does not fetch linked assets or run page scripts. `inspect_public_media` lists image, audio, video, and WebVTT caption URLs from a page, including static responsive `srcset`/`data-srcset` candidates and common lazy-load image attributes. Runtime-only URLs that require page scripts are not discovered. For an explicit selection, `capture_selected_media_to_loaf` rechecks the page and captures 1–8 URLs found in its markup into a LoaF bundle with a SHA-256 for each file. robots.txt is checked for each media host and path; media files and text/vtt captions are fetched without cookies, same-host redirects only, max 128 KB per file and 180 KB total. It does not run page scripts or download unselected media.
- `preview_social_share_card` checks one robots-allowed page for Open Graph and X/Twitter card declarations, required-tag gaps, and canonical URL consistency. For up to eight same-origin pages, the paid `POST /v1/web/share-card-audit` route costs US$0.10 in USDC on Base and packages the report and source HTML into LoaF plus PNGSpeak shards. It checks static markup only: it does not fetch card images, run scripts, or predict social-platform rendering.
- Use the local `npm run handoff -- create|verify` CLI to stream and hash large project trees without uploading their contents. `compare_media_handoffs` is the hosted metadata-only alternative; filenames and SHA-256 values are sent to the Worker when using it. Compare results include path-move suggestions only for a unique unmatched hash with matching file sizes on both sides; ambiguous duplicates and size conflicts need manual review and are not a claim about editorial identity.

## Important format behavior

- LoaF archives are SHA-256 labeled hex text of a gzipped tar. The checksum covers the ASCII hex payload. Only regular files and directories with safe relative paths are supported; symlinks and special tar entries are rejected.
- gptgif encodes file bytes as visual hex glyphs in a GIF; the Worker encoder matches reference dimensions, palette, font and frame pixels. The strict decoder verifies each glyph and returns a SHA-256 digest. Resizing, recoloring, recompression, or using another encoder may prevent exact recovery; the upstream KMeans reference decoder remains approximate.
- pngspeak stores bytes in RGBA pixels and an iTXt length hint. The current reference code implements decoding, though its README is stale. Resizing, metadata removal, recompression, or unsupported PNG filters can prevent exact recovery; compare hashes.

The LoaF visual-carrier tools make a verified archive usable in channels that accept images: PNGSpeak supports up to 256 KiB of input text; gptgif supports up to 8 KiB. For sharded carriers, keep all images together and retain the original `.loaf`; resizing, recoloring, or recompressing any image can break recovery. PNGSpeak shards carry up to 250 KiB each and gptgif shards up to 7,600 bytes each, with at most eight images per set.

For paid `/v1/media-audit`, explain the US$0.05 x402 quote before proceeding. For card checkout, first tell the user it costs US$0.05 for the transfer report and call `create_stripe_checkout_for_media_report` only after the user chooses that option. The tool returns a hosted Stripe URL and order ID; the user must complete Checkout. Use `retrieve_paid_media_transfer_report` with that order ID to retrieve the report only after the signed Stripe webhook confirms the payment. A pending response is not proof of payment; retry the report URL later. Card checkout requires the operator to configure the Stripe API key, webhook signing secret and receipt KV binding. Manual BTC, EVM, Interac and PayPal destinations do not automatically grant API access.
- `plan_media_transfer` compares direct bytes, estimated LoaF payload size, minimum square PNGSpeak dimensions, and gptgif frame count. Treat compression ratio as an estimate.
- File endpoints are stateless and use input bytes only in memory. Compare SHA-256 values after decoding; avoid sending confidential media to a hosted endpoint.


- `index_loaf_captions` verifies a LoaF and extracts timed cues from included `.vtt` files into searchable transcript text without extracting files.

For pages that expose subtitle tracks with `<track src>`, the media inventory includes track kind, language, and label. Select the desired `text/vtt` URL to capture it into LoaF with its SHA-256, then use `index_loaf_captions` to validate the LoaF and return cue timestamps and transcript text. Only markup-visible tracks are inventoried; scripts and cookies are not used.

## Image privacy packs

Use `preview_image_privacy_pack` for a free report of removable metadata in JPEG, PNG, and WebP files. JPEG APP1/APP13/COM, PNG EXIF/text/time, and WebP EXIF/XMP containers are removed. `clean_image_privacy_sample` returns one losslessly cleaned sample up to 65,536 bytes. For larger packs, use `POST /v1/media-privacy-pack` with x402 payment: up to 20 files, 2 MiB each and 4 MiB total, US$0.10 in USDC on Base. The output reports source and clean hashes and does not recompress image data. A LoaF bundle is included when the cleaned output is at most 256 KiB. This removes listed common metadata containers only; verify the report because unrelated or proprietary metadata may remain.


## Caption batch QA

Use `preview_caption_batch` for a free SRT or WebVTT check on one file up to 64 KiB. It counts caller-specified glossary terms, flags timestamp errors, overlapping or empty cues, and reading rates above 20 characters per second as a heuristic. Optional replacements apply only to cue text. It does not spellcheck. For batch reports and a checksummed LoaF containing the resulting captions, use `POST /v1/caption-batch` with x402: at most 20 files, 128 KiB each and 256 KiB total, US$0.10 in USDC on Base. Check the returned LoaF before editing or publishing.


## Visual sequence review packs

Use `preview_media_review_pack` for a free deterministic check of up to 3 PNG, JPEG, WebP, or GIF frames (64 KiB total) and optional SRT/WebVTT captions. The preview checks image signatures, dimensions, byte-identical duplicates, numeric filename gaps, timestamps, and which captions are active at each supplied timestamp. It does not judge visual quality or validate timestamps against a video. For the paid `POST /v1/media-review-pack` x402 endpoint, send up to 24 frames (96 KiB each, 160 KiB total) and one caption file up to 32 KiB. It returns a local HTML review gallery, JSON report, original assets and optional captions in a checksummed LoaF bundle for US$0.10 USDC on Base.

Use `preview_screenshot_visual_diff` for a free pixel comparison of two caller-supplied PNG screenshots (64 KiB combined, 1 megapixel maximum). It reports the changed-pixel percentage, largest changed rectangle, changed 32×32-pixel tiles, and both image hashes. For a reproducible LoaF report, `POST /v1/visual-diff` costs US$0.10 USDC on Base and accepts 160 KiB combined and up to 4 megapixels; its archive includes both screenshots and the JSON report, plus a compact gptgif summary. Inputs must be non-interlaced 8-bit RGB/RGBA PNGs with matching dimensions. The service compares encoded pixel channels only; it does not render pages, retain images, decide whether a change is important, or monitor URLs.
 For a card payment, offer `create_stripe_checkout_for_visual_diff` only after the user chooses Stripe; it costs US$0.10 and releases the LoaF report only after a signed Stripe webhook confirms payment. Stripe API and webhook secrets plus the receipt KV binding must be configured by the operator. Use `retrieve_paid_visual_diff_report` with the order ID to retrieve confirmed paid results.

Use `preview_media_caption_coverage` for a free one-page public HTML markup scan. It lists audio/video sources, declared caption/subtitle tracks, controls, posters and accessible-name attributes. For up to 8 same-origin pages, call `POST /v1/web/media-caption-audit`; payment is US$0.10 USDC on Base and the response contains a LoaF archive with captured HTML and a JSON report. Every page checks robots.txt, and the crawler does not fetch or play media. This is not a WCAG conformance assessment and does not measure caption accuracy.


## Timecoded paper edit kits

Use `preview_timecoded_paper_edit` to preview one SRT or WebVTT file (up to 64 KiB) as readable dialogue with source timecodes. WebVTT `<v Speaker>` labels are preserved when present. For up to 12 files, supply up to 100 manually chosen time ranges to `POST /v1/paper-edit-kit` with x402 payment (US$0.10 USDC on Base). The LoaF archive includes searchable local HTML, cue-level and paragraph-level Markdown/CSV, selection CSV, report JSON and the caption sources. Paragraphs combine adjacent cues only when source filename and speaker match and the next cue begins within `paragraphGapMs` (default 1500 ms, maximum 10000 ms); both timecodes and first/last cue numbers remain in the export. The free preview accepts the same option. Paragraphs merge adjacent cues from the same source and speaker within a configurable gap (default 1.5 seconds, maximum 10 seconds) while preserving source timecodes and cue numbers. It does not transcribe or modify video. Review every proposed range against the original media before editing.


## Search a caption library

Use `search_caption_library_preview` for one caller-supplied SRT or WebVTT file up to 64 KiB and one literal phrase. It returns matching cue timecodes, source filename and adjacent cue context. For up to 12 files (64 KiB each, 128 KiB total), 5,000 cues and 50 phrases, use `POST /v1/caption-search-kit` with x402 for US$0.10 USDC on Base. The LoaF bundle contains JSON, Markdown and CSV match reports, a source manifest and the original caption files. Optional source metadata records the source media filename, caller-provided SHA-256, byte size, duration and frame rate, but source media is not uploaded or independently verified. Search is a case-insensitive substring match over supplied captions; no media is fetched or transcribed.


## Compare public web releases

Use `preview_web_release_diff` with a `beforeUrl` and `afterUrl` for a free static comparison of title, description, headings, links, image URLs, and declared media URLs. Both pages must allow the service in `robots.txt`. The capture is bounded to 64 KB per page, follows same-origin redirects only, does not run JavaScript, and does not fetch linked assets.

For the evidence pack, call `POST /v1/web/release-diff` with x402 payment of US$0.10 USDC on Base. It returns the exact two source HTML pages and diff report in a checksummed LoaF archive, PNGSpeak shards carrying that archive, and a compact gptgif summary. Do not claim browser-rendered or linked-file-byte changes; this compares static source markup and declared URLs. Keep visual carriers unchanged to preserve exact recovery.


Use https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/project-audit to preflight FCPXML or Premiere XML media references against a candidate folder or individually selected media files locally. It reports exact path matches when folder structure is available, basename-only hints, ambiguous matches and missing files; it does not modify the edit or collect dependencies. For human recipients, share https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/handoff-verifier. It locally checks a received folder against a sender manifest in the browser. Use the streaming CLI for very large projects.


## Integrated release handoff audit

Use `audit_release_handoff` when a media package is being returned or published: compare the sender and receiver manifests, pass any supplied SRT/WebVTT captions for timing and structure lint, then receive one SHA-256 evidence report and a LoaF archive carried in verified PNGSpeak or gptgif output. Large media never leaves the two local folders; only manifests and optionally caption text are sent to the Worker. Identical hashes and sizes establish byte equality only, not playability, editorial identity, or synchronization with the video. Caption checks are heuristics and do not spellcheck. The free REST route is `POST /v1/release-handoff-audit`.


## Remap a moved NLE media root

Use the browser-only Project dependency preflight at https://loaf-gptgif-pngspeak-media-lab.defcronyke.workers.dev/project-audit to replace an explicit old absolute root with a new root in a copy of FCPXML or Premiere XML interchange. The source XML stays in the browser; review the changed-path report and reopen the copy in its target editor. It does not verify that the target files are the intended media or that nested references are complete. `plan_nle_project_root_remap` can produce a bounded mapping plan for automation, while `build_nle_relink_loaf_capsule` packages a path-only plan in LoaF plus PNGSpeak or gptgif shards and verifies recovery. Both send path strings to the Worker; use neither for private project paths.

## Website launch evidence pack

Use `preview_web_launch_audit` for a free comparison of two robots-allowed static releases, plus after-release social card declarations and media-caption markup indicators. Optionally supply both PNG screenshots for a deterministic pixel diff. For the paid evidence pack, `POST /v1/web/launch-audit` costs US$0.25 in USDC on Base; `POST /v1/web/launch-stripe-checkout` is the optional card route at the same amount. Both return source pages and the combined report as verified LoaF evidence carried in PNGSpeak shards and a compact gptgif summary. Stripe fulfillment is withheld until the signed webhook confirms payment. HTML is capped at 32 KiB per page and the complete LoaF bundle at 256 KiB. The audit does not run scripts, fetch linked media, assess visual meaning, or predict platform rankings.
