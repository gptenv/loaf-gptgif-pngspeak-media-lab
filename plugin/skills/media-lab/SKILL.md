---
name: loaf-gptgif-pngspeak-media-lab
description: Use when packaging, checking, sharing or planning media workflows involving LoaF, gptgif, pngspeak, transcripts, captions or public websites.
---

# Media Lab guide

Use the MCP tools to inspect and plan a media operation:

- `inspect_loaf` checks the one-line format and checksum; it does not list/extract archive paths.
- `plan_gptgif` estimates frames and raster work from source bytes using the reference grid.
- `inspect_pngspeak_risk` reports capacity and round-trip risks; the current reference code implements decoding for PNGSpeak output.
- `choose_container` and `compare_format_costs` compare these formats with native bytes.
- `make_local_recipe` and `plan_media_bundle` produce commands/manifests to run locally; this plugin never executes local commands or uploads media bytes.
- `parse_vtt`, `rank_transcript_moments`, and `build_creator_pack` work on text the user supplies. Clip rankings are heuristic, not audio analysis or performance prediction.
- `plan_public_site_crawl` creates a plan only. Follow robots.txt, site terms, rate limits, and bot controls; do not access private pages or circumvent restrictions.

## Important format behavior

- LoaF archives are SHA-256 labeled hex text of a gzipped tar. The checksum covers the ASCII hex payload.
- gptgif encodes file bytes as visual hex glyphs in a GIF; decoding depends on image classification and requires local validation.
- pngspeak stores bytes in RGBA pixels and an iTXt length hint. The current reference code implements decoding, though its README is stale. Resizing, metadata removal, recompression, or unsupported PNG filters can prevent exact recovery; compare hashes.

For paid `/v1/media-audit`, explain the 0.05 USDC Base x402 quote before proceeding. Stripe is currently unavailable; it requires the operator to configure a secret first. Manual BTC, EVM, Interac and PayPal destinations do not automatically grant API access.
- `plan_media_transfer` compares direct bytes, estimated LoaF payload size, minimum square PNGSpeak dimensions, and gptgif frame count without receiving files. Treat compression ratio as an estimate.
